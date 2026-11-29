import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { LoginResult, SessionRole } from '@/api/session'

// 公开站暂无会话查询和退出接口，首版只把公开站令牌保存在当前标签页。
const sessionKey = 'acgbox-public-session'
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
function readStored(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(sessionKey)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<StoredSession>
    const valid = typeof value.token === 'string' && value.token.length > 0 &&
      typeof value.username === 'string' && value.username.length > 0 &&
      Number.isSafeInteger(value.id) && (value.id ?? 0) > 0 &&
      isSessionRole(value.role) &&
      typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt) &&
      value.expiresAt > Date.now()
    if (!valid) {
      sessionStorage.removeItem(sessionKey)
      return null
    }
    return value as StoredSession
  } catch {
    // 存储受限时按游客处理，不影响浏览目录和详情。
    return null
  }
}

export const usePublicSession = defineStore('publicSession', () => {
  const session = ref<StoredSession | null>(readStored())
  const user = computed(() => session.value ? { id: session.value.id, username: session.value.username } : null)
  const signedIn = computed(() => session.value !== null)
  let timer: number | undefined

  function persist() {
    try {
      if (session.value) sessionStorage.setItem(sessionKey, JSON.stringify(session.value))
      else sessionStorage.removeItem(sessionKey)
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
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timer = undefined
    }
    session.value = null
    persist()
  }

  scheduleExpiry()

  return { session, user, signedIn, signIn, signOut }
})
