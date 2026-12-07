import { computed, onScopeDispose, ref } from 'vue'
import { defineStore } from 'pinia'
import type { LoginResult, SessionRole } from '@/api/session'

// 同源页面共享公开站会话，跨重启恢复时仍使用服务端签发的有效期。
const sessionKey = 'acgbox-public-session'
// 退出后记录空会话，防止仍打开的旧标签页恢复 sessionStorage 里的旧令牌。
const signedOut = 'null'
// 超过这个毫秒数的定时器会被浏览器立即触发，需要分段等待。
const maxTimerDelay = 2_147_483_647
// 公开站只接受已启用的三种账号角色，其他取值按无效会话处理。
const sessionRoles = new Set<string>(['USER', 'EDITOR', 'ADMIN'])

function isSessionRole(value: unknown): value is SessionRole {
  return typeof value === 'string' && sessionRoles.has(value)
}

interface StoredSession {
  token: string
  expiresAt: number
  id: number
  username: string
  role: SessionRole
}

// 读取时逐项校验字段、角色和有效期，损坏或已过期的会话直接丢弃并回到游客。
function readStored(raw: string | null): StoredSession | null {
  try {
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<StoredSession> | null
    if (!value) return null
    const valid = typeof value.token === 'string' && value.token.length > 0 &&
      typeof value.username === 'string' && value.username.length > 0 &&
      Number.isSafeInteger(value.id) && (value.id ?? 0) > 0 &&
      isSessionRole(value.role) &&
      typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt) &&
      value.expiresAt > Date.now()
    return valid ? value as StoredSession : null
  } catch {
    return null
  }
}

function restoreSession(): StoredSession | null {
  let current: StoredSession | null = null
  try {
    const saved = localStorage.getItem(sessionKey)
    if (saved !== null) {
      current = readStored(saved)
      if (!current && saved !== signedOut) localStorage.setItem(sessionKey, signedOut)
      return current
    }
    // 已打开的旧标签页可以沿用有效登录，首次恢复时迁移到持久存储。
    current = readStored(sessionStorage.getItem(sessionKey))
    if (current) {
      localStorage.setItem(sessionKey, JSON.stringify(current))
      sessionStorage.removeItem(sessionKey)
    }
  } catch {
    // 存储受限时继续使用当前页已读取到的会话。
  }
  return current
}

export const usePublicSession = defineStore('publicSession', () => {
  const session = ref<StoredSession | null>(restoreSession())
  const user = computed(() => session.value ? { id: session.value.id, username: session.value.username } : null)
  const signedIn = computed(() => session.value !== null)
  let timer: number | undefined

  function persist() {
    try {
      localStorage.setItem(sessionKey, JSON.stringify(session.value))
    } catch {
      // 存储不可用时仅保留当前页面的会话状态。
    }
  }

  // 令牌到期即回游客，长有效期分段等待以便提前结束的计时器重新计算。
  function scheduleExpiry() {
    if (timer !== undefined) window.clearTimeout(timer)
    timer = undefined
    const current = session.value
    if (!current) return
    const remaining = current.expiresAt - Date.now()
    if (remaining <= 0) {
      signOut()
      return
    }
    timer = window.setTimeout(() => {
      timer = undefined
      if (!session.value) return
      if (Date.now() >= session.value.expiresAt) signOut()
      else scheduleExpiry()
    }, Math.min(remaining, maxTimerDelay))
  }

  // 只接受公开站签发的令牌，角色必须是服务端返回的真实角色；密码和验证码不会进入会话状态。
  function signIn(result: LoginResult) {
    if (!result.token || !result.username || !isSessionRole(result.role) ||
      !Number.isFinite(result.expiresIn) || result.expiresIn <= 0) {
      throw new Error('登录返回的数据不完整，请稍后重试。')
    }
    session.value = {
      token: result.token,
      expiresAt: Date.now() + result.expiresIn * 1000,
      id: result.id,
      username: result.username,
      role: result.role,
    }
    persist()
    scheduleExpiry()
  }

  // 仅清除本站本地会话，不调用管理端路径也不会伪造服务端吊销。
  function signOut() {
    const previous = session.value
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timer = undefined
    }
    session.value = null
    try {
      // 旧会话过期时，只清除对应令牌，避免覆盖其他标签页刚保存的新登录。
      const raw = localStorage.getItem(sessionKey)
      const saved = raw && JSON.parse(raw) as Partial<StoredSession> | null
      if (!saved || saved.token === previous?.token) localStorage.setItem(sessionKey, signedOut)
    } catch {
      // 存储不可用时，当前页面仍已退出。
    }
  }

  function syncSession(event: StorageEvent) {
    if (event.storageArea !== localStorage || (event.key !== sessionKey && event.key !== null)) return
    // 读取最新值，避免迟到的存储事件覆盖刚完成的登录或退出。
    const current = readStored(localStorage.getItem(sessionKey))
    if (current?.token === session.value?.token && current?.expiresAt === session.value?.expiresAt) return
    session.value = current
    scheduleExpiry()
  }

  scheduleExpiry()
  window.addEventListener('storage', syncSession)
  onScopeDispose(() => {
    window.removeEventListener('storage', syncSession)
    if (timer !== undefined) window.clearTimeout(timer)
  })

  return { session, user, signedIn, signIn, signOut }
})
