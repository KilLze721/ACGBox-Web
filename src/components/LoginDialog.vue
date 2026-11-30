<script setup lang="ts">
/**
 * 公开站账号弹窗：登录与注册是同一弹窗内的两个页面，底部的文字入口互相跳转。
 * 切换页签、切换页面、修改邮箱或关闭时中止未完成的请求，避免旧响应改写当前表单。
 */
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { authCodes, getCaptchaConfig, loginWithCode, loginWithPassword, registerAccount, sendLoginCode, sendRegisterCode, WebAuthError } from '@/api/session'
import type { CaptchaProof, CaptchaScene } from '@/api/session'
import { captchaUnavailable } from '@/api/captcha'
import CaptchaDialog from '@/components/CaptchaDialog.vue'
import CatalogIcon from '@/components/CatalogIcon.vue'
import { usePublicSession } from '@/stores/session'

type LoginMode = 'password' | 'code'
type DialogView = 'login' | 'register'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; 'signed-in': [] }>()

const session = usePublicSession()
// 服务端限制同一账号 60 秒重发、验证码 5 分钟有效，此处只做界面提示与冷却。
const resendCooldown = 60_000
const codeValidMinutes = 5
// 站内票据有效 120 秒，只在当前表单内保留，不写入会话。
const proofLifetime = 120_000
// Gmail、163、QQ 等邮箱都可能把验证码投进垃圾邮件，所有域名使用同一句提醒。
const spamFolderHint = '如果未收到验证码，请查看邮箱的「垃圾邮件」文件夹。'
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const dialog = ref<HTMLDialogElement>()
const title = ref<HTMLHeadingElement>()
const emailInput = ref<HTMLInputElement>()
const passwordInput = ref<HTMLInputElement>()
const codeInput = ref<HTMLInputElement>()
const sendButton = ref<HTMLButtonElement>()
const tabPassword = ref<HTMLButtonElement>()
const tabCode = ref<HTMLButtonElement>()
const successButton = ref<HTMLButtonElement>()
const captchaDialog = ref<InstanceType<typeof CaptchaDialog>>()

// 登录页签方式与登录/注册页面互不干扰：页签只在登录页出现。
const view = ref<DialogView>('login')
const mode = ref<LoginMode>('password')
const email = ref('')
const password = ref('')
const code = ref('')
const passwordVisible = ref(false)
const emailError = ref('')
const secretError = ref('')
const requestError = ref('')
const notice = ref('')
const submitting = ref(false)
const sending = ref(false)
const verifying = ref(false)
const now = ref(Date.now())
// 注册成功后展示后端生成的账号编号，不在前端推算。
const registeredAccount = ref('')
// 登录与注册的验证码用途各自计时，关闭后重新打开同一邮箱仍能继续倒计时。
const loginCode = reactive({ resendAt: 0, email: '' })
const registerCode = reactive({ resendAt: 0, email: '' })
const submitLimits = reactive(new Map<string, { deadline: number; message: string }>())

let returnFocus: HTMLElement | null = null
let clock: number | undefined
let controller: AbortController | undefined
let requestSeq = 0
let passwordChallengeRequired = false
let retryProof: { proof: CaptchaProof; expiresAt: number } | undefined

// 邮箱只去首尾空格并保留大小写，密码按原值提交。
const trimmedEmail = computed(() => email.value.trim())
// 当前页面使用的验证码用途，登录与注册各自保留冷却。
const activeCode = computed(() => view.value === 'register' ? registerCode : loginCode)
const remaining = computed(() => Math.max(0, Math.ceil((activeCode.value.resendAt - now.value) / 1000)))
const passwordLogin = computed(() => view.value === 'login' && mode.value === 'password')
const busy = computed(() => submitting.value || sending.value || verifying.value)
const limitKey = computed(() => `${view.value}/${trimmedEmail.value.toLowerCase()}`)
const submitLimit = computed(() => passwordLogin.value ? undefined : submitLimits.get(limitKey.value))
const retryRemaining = computed(() => Math.max(0, Math.ceil(((submitLimit.value?.deadline ?? 0) - now.value) / 1000)))
const sendLabel = computed(() => {
  if (verifying.value && sending.value) return '验证中…'
  if (sending.value) return '发送中…'
  if (remaining.value > 0) return `${remaining.value} 秒后重发`
  if (activeCode.value.email && activeCode.value.email === trimmedEmail.value) return '重新获取'
  return '获取验证码'
})
const sendDisabled = computed(() => busy.value || remaining.value > 0)
const submitLabel = computed(() => {
  if (verifying.value && !sending.value) return '验证中…'
  if (submitting.value) return view.value === 'register' ? '注册中…' : '登录中…'
  return view.value === 'register' ? '注册' : '登录'
})

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback
}

function startClock() {
  stopClock()
  now.value = Date.now()
  clock = window.setInterval(() => {
    now.value = Date.now()
    if (retryProof && retryProof.expiresAt <= now.value) retryProof = undefined
    for (const [key, limit] of submitLimits) {
      if (limit.deadline <= now.value) submitLimits.delete(key)
    }
  }, 250)
}

function stopClock() {
  if (clock === undefined) return
  window.clearInterval(clock)
  clock = undefined
}

// 递增请求序号并中止旧请求，迟到的响应据此直接丢弃。
function cancelPending() {
  requestSeq += 1
  controller?.abort()
  controller = undefined
  sending.value = false
  submitting.value = false
  verifying.value = false
}

function beginRequest() {
  cancelPending()
  controller = new AbortController()
  return { seq: requestSeq, signal: controller.signal }
}

// 关窗和重新打开都清空密码与验证码，敏感值不留在组件状态里。
function clearSecrets() {
  passwordChallengeRequired = false
  retryProof = undefined
  password.value = ''
  code.value = ''
  passwordVisible.value = false
  emailError.value = ''
  secretError.value = ''
  requestError.value = ''
  registeredAccount.value = ''
}

// 每次打开都回到登录页的邮箱密码页签并清空上次输入，发码冷却按邮箱保留。
function resetFields() {
  clearSecrets()
  view.value = 'login'
  mode.value = 'password'
  email.value = ''
  notice.value = ''
}

// 登录页与注册页底部的中文入口在同一个弹窗内切换，邮箱保留，密码和验证码清空。
function switchView(next: DialogView) {
  if (view.value === next) return
  cancelPending()
  notice.value = ''
  clearSecrets()
  view.value = next
  void nextTick(() => title.value?.focus())
}

// 原生 close 事件只做本地收尾，不改变父组件状态；它可能异步晚于下一次打开，仍在打开时按旧事件忽略。
function handleClose() {
  if (dialog.value?.open) return
  stopClock()
  cancelPending()
  notice.value = ''
  clearSecrets()
  const target = returnFocus
  returnFocus = null
  // 关闭后把焦点还给打开弹窗的账号入口，避免焦点落在文档开头。
  if (target?.isConnected) target.focus()
}

// 关闭的唯一状态入口：先同步收回父组件的开关，再关闭原生弹窗。
function requestClose() {
  cancelPending()
  emit('update:open', false)
  if (dialog.value?.open) dialog.value.close()
}

// Escape 先阻止浏览器自行关闭，使关闭按钮、Escape 和登录成功走同一条路径。
function handleCancel(event: Event) {
  event.preventDefault()
  requestClose()
}

watch(() => props.open, async (open) => {
  if (open) {
    if (dialog.value?.open) return
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    resetFields()
    dialog.value?.showModal()
    startClock()
    await nextTick()
    title.value?.focus()
  } else if (dialog.value?.open) {
    cancelPending()
    dialog.value.close()
  }
}, { immediate: true })

onBeforeUnmount(() => {
  stopClock()
  cancelPending()
  if (dialog.value?.open) dialog.value.close()
})

function readEmail() {
  const value = trimmedEmail.value
  if (!value) {
    emailError.value = '请输入邮箱。'
    return ''
  }
  if (value.length > 254 || !emailPattern.test(value)) {
    emailError.value = '请输入正确的邮箱格式。'
    return ''
  }
  emailError.value = ''
  return value
}

// 邮箱变化说明旧验证码不再对应，同时中止正在进行中的请求。
function onEmailInput() {
  passwordChallengeRequired = false
  retryProof = undefined
  emailError.value = ''
  requestError.value = ''
  code.value = ''
  notice.value = ''
  if (busy.value) cancelPending()
}

// 验证码只保留 6 位半角数字，全角数字和其他字符不会进入提交值。
function onCodeInput(event: Event) {
  const input = event.target as HTMLInputElement
  const digits = input.value.replace(/[^0-9]/g, '').slice(0, 6)
  code.value = digits
  if (input.value !== digits) input.value = digits
  secretError.value = ''
}

// 切换方式只改表单内容，不移动焦点：键盘切换后仍停在页签上，按 Tab 再进入表单。
function setMode(next: LoginMode) {
  if (mode.value === next) return
  cancelPending()
  mode.value = next
  notice.value = ''
  clearSecrets()
}

// 两个登录页签按左右方向键循环切换，Home 和 End 直达首尾。
function onTabKeydown(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const next: LoginMode = event.key === 'Home'
    ? 'password'
    : event.key === 'End' ? 'code' : mode.value === 'password' ? 'code' : 'password'
  setMode(next)
  // 焦点停在页签上，按 Tab 再进入表单。
  if (next === 'password') tabPassword.value?.focus()
  else tabCode.value?.focus()
}

// 区分服务端关闭验证、用户取消和成功取得票据，旧操作不接收回调。
async function getProof(scene: CaptchaScene, seq: number, signal: AbortSignal, reason = '') {
  verifying.value = true
  try {
    const enabled = await getCaptchaConfig(signal)
    if (seq !== requestSeq) return null
    if (!enabled) return undefined
    if (!captchaDialog.value) throw new Error(captchaUnavailable)
    return await captchaDialog.value.challenge(scene, signal, reason)
  } finally {
    if (seq === requestSeq) verifying.value = false
  }
}

function captchaErrorText(error: unknown, fallback: string) {
  if (error instanceof WebAuthError) {
    if (error.code === authCodes.captchaRequired) return '请完成人机验证后重试。'
    if (error.code === authCodes.captchaInvalid) return '人机验证已失效，请重新验证。'
    if (error.code === authCodes.captchaUnavailable) return captchaUnavailable
  }
  return messageOf(error, fallback)
}

async function sendCode() {
  if (sendDisabled.value) return
  const registering = view.value === 'register'
  if (!registering && mode.value !== 'code') return
  const address = readEmail()
  if (!address) {
    emailInput.value?.focus()
    return
  }
  const purpose = registering ? registerCode : loginCode
  const { seq, signal } = beginRequest()
  sending.value = true
  requestError.value = ''
  secretError.value = ''
  notice.value = ''
  let restoreFocus = false
  try {
    const proof = await getProof(registering ? 'registerCode' : 'loginCode', seq, signal)
    if (seq !== requestSeq) return
    if (proof === null) {
      notice.value = '已取消人机验证。'
      restoreFocus = true
      return
    }
    await (registering ? sendRegisterCode(address, signal, proof) : sendLoginCode(address, signal, proof))
    if (seq !== requestSeq) return
    code.value = ''
    purpose.email = address
    purpose.resendAt = Date.now() + resendCooldown
    now.value = Date.now()
    // 登录和注册的成功发码都提示受理结果并提醒检查垃圾邮件，不透露邮箱是否已经存在。
    notice.value = `若该邮箱可${registering ? '注册' : '登录'}，验证码已发送，${codeValidMinutes} 分钟内有效。${spamFolderHint}`
    await nextTick()
    codeInput.value?.focus()
  } catch (error) {
    if (seq !== requestSeq) return
    const message = captchaErrorText(error, '验证码发送失败，请稍后重试。')
    requestError.value = registering ? registerErrorText(message) : message
    restoreFocus = true
  } finally {
    if (seq === requestSeq) {
      sending.value = false
      // 恢复按钮可用后把键盘焦点交还给发码入口。
      if (restoreFocus) {
        await nextTick()
        if (seq === requestSeq) sendButton.value?.focus()
      }
    }
  }
}

// 已注册等提示由后端给出，这里只附加“可切回登录”的引导，不改变原提示。
function registerErrorText(message: string) {
  if (!/已注册|已存在|已被注册/.test(message)) return message
  const hint = '可切换到「邮箱密码」登录。'
  return /[。！？]$/.test(message) ? `${message}${hint}` : `${message}，${hint}`
}

// 密码失败后仅获取下一次提交用的票据，清空已知失败的密码，等待用户手动提交。
async function verifyPasswordRetry(seq: number, signal: AbortSignal) {
  password.value = ''
  passwordVisible.value = false
  retryProof = undefined
  try {
    // 登录框被验证弹窗遮住时，由顶层弹窗展示触发验证的原因。
    const proof = await getProof('passwordRetry', seq, signal, requestError.value)
    if (seq !== requestSeq || proof === null) return
    if (proof) retryProof = { proof, expiresAt: Date.now() + proofLifetime }
    else passwordChallengeRequired = false
    requestError.value = ''
    notice.value = proof ? '人机验证已通过，请重新输入密码。' : '请重新输入密码。'
  } catch (error) {
    if (seq === requestSeq) requestError.value = captchaErrorText(error, captchaUnavailable)
  } finally {
    if (seq === requestSeq) passwordInput.value?.focus()
  }
}

async function submit() {
  if (busy.value || retryRemaining.value > 0) return
  const address = readEmail()
  if (!address) {
    emailInput.value?.focus()
    return
  }
  secretError.value = ''
  const registering = view.value === 'register'
  const usingPassword = passwordLogin.value
  if (usingPassword) {
    notice.value = ''
    if (passwordChallengeRequired && (!retryProof || retryProof.expiresAt <= Date.now())) {
      const { seq, signal } = beginRequest()
      await verifyPasswordRetry(seq, signal)
      return
    }
  }
  requestError.value = ''
  if (registering) {
    if (!/^[0-9]{6}$/.test(code.value)) {
      secretError.value = '请输入 6 位数字验证码。'
      codeInput.value?.focus()
      return
    }
    if (!password.value) {
      secretError.value = '请设置登录密码。'
      passwordInput.value?.focus()
      return
    }
  } else if (usingPassword) {
    if (!password.value) {
      secretError.value = '请输入密码。'
      passwordInput.value?.focus()
      return
    }
  } else if (!/^[0-9]{6}$/.test(code.value)) {
    secretError.value = '请输入 6 位数字验证码。'
    codeInput.value?.focus()
    return
  }

  const { seq, signal } = beginRequest()
  const key = limitKey.value
  submitting.value = true
  try {
    const proof = retryProof?.proof
    retryProof = undefined
    const result = registering
      ? await registerAccount(address, code.value, password.value, signal)
      : usingPassword
        ? await loginWithPassword(address, password.value, signal, proof)
        : await loginWithCode(address, code.value, signal)
    if (seq !== requestSeq) return
    session.signIn(result)
    emit('signed-in')
    if (registering) {
      // 注册成功即自动登录；弹窗保留成功状态，明确显示后端生成的账号编号。
      registeredAccount.value = result.username
      await nextTick()
      successButton.value?.focus()
      return
    }
    requestClose()
  } catch (error) {
    if (seq !== requestSeq) return
    if (usingPassword && error instanceof WebAuthError &&
      (error.code === authCodes.captchaRequired || error.code === authCodes.captchaInvalid)) {
      passwordChallengeRequired = true
      requestError.value = error.code === authCodes.captchaRequired ? error.message : captchaErrorText(error, '')
      // 等内层表单先渲染后端提示，再打开验证弹窗。
      await nextTick()
      if (seq === requestSeq) await verifyPasswordRetry(seq, signal)
      return
    }
    if (!usingPassword && error instanceof WebAuthError && error.code === authCodes.rateLimited &&
      typeof error.retryAfterSeconds === 'number' && Number.isFinite(error.retryAfterSeconds) && error.retryAfterSeconds > 0) {
      now.value = Date.now()
      submitLimits.set(key, { deadline: now.value + error.retryAfterSeconds * 1000, message: error.message })
      return
    }
    const message = messageOf(error, registering ? '注册失败，请稍后重试。' : '登录失败，请稍后重试。')
    requestError.value = registering ? registerErrorText(message) : captchaErrorText(error, message)
  } finally {
    if (seq === requestSeq) submitting.value = false
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="login-dialog"
    aria-labelledby="login-title"
    @close="handleClose"
    @cancel="handleCancel"
  >
    <div class="login-head">
      <span class="login-brand">
        <span class="brand-mark" aria-hidden="true"><CatalogIcon name="mail" /></span>ACGBox
      </span>
      <button class="login-close" type="button" aria-label="关闭登录" @click="requestClose">
        <CatalogIcon name="close" />
      </button>
    </div>
    <div class="login-body">
      <h2 id="login-title" ref="title" tabindex="-1">{{ view === 'login' ? '登录公开资料库' : '注册ACGBox' }}</h2>
      <p class="login-context">浏览目录和作品无需登录，登录只在当前标签页建立账号会话。</p>

      <div v-if="view === 'login'" class="login-tabs" role="tablist" aria-label="邮箱登录方式" @keydown="onTabKeydown">
        <button
          id="login-tab-password"
          ref="tabPassword"
          class="login-tab"
          type="button"
          role="tab"
          aria-controls="login-panel"
          :aria-selected="mode === 'password'"
          :tabindex="mode === 'password' ? 0 : -1"
          @click="setMode('password')"
        >邮箱密码</button>
        <button
          id="login-tab-code"
          ref="tabCode"
          class="login-tab"
          type="button"
          role="tab"
          aria-controls="login-panel"
          :aria-selected="mode === 'code'"
          :tabindex="mode === 'code' ? 0 : -1"
          @click="setMode('code')"
        >邮箱验证码</button>
      </div>

      <div
        class="login-page"
        :class="{ 'login-page-register': view === 'register' }"
        :id="view === 'login' ? 'login-panel' : 'register-panel'"
        :role="view === 'login' ? 'tabpanel' : undefined"
        :aria-labelledby="view === 'login' ? `login-tab-${mode}` : undefined"
      >
        <template v-if="registeredAccount">
          <div class="login-fields">
            <p class="login-code-note" role="status">注册成功，已自动登录。</p>
            <p class="login-account">账号编号 <strong>{{ registeredAccount }}</strong></p>
          </div>
          <button ref="successButton" class="login-submit" type="button" @click="requestClose">开始浏览</button>
        </template>
        <form v-else novalidate autocomplete="off" @submit.prevent="submit">
          <div class="login-fields">
            <div class="login-field">
              <label for="login-email">邮箱</label>
              <div class="login-input-action">
                <input
                  id="login-email"
                  ref="emailInput"
                  v-model="email"
                  type="email"
                  maxlength="254"
                  spellcheck="false"
                  autocapitalize="none"
                  placeholder="reader@example.com"
                  :aria-invalid="emailError ? 'true' : undefined"
                  :aria-describedby="emailError ? 'login-email-error' : undefined"
                  @input="onEmailInput"
                >
                <button
                  v-if="view === 'register' || mode === 'code'"
                  ref="sendButton"
                  class="login-send"
                  type="button"
                  :disabled="sendDisabled"
                  @click="sendCode"
                >{{ sendLabel }}</button>
              </div>
              <p v-if="emailError" id="login-email-error" class="login-error" role="alert">{{ emailError }}</p>
              <p v-if="notice" class="login-code-note" role="status">{{ notice }}</p>
            </div>

            <div v-if="view === 'register' || mode === 'code'" class="login-field">
              <label for="login-code">{{ view === 'register' ? '邮箱验证码' : '验证码' }}</label>
              <input
                id="login-code"
                ref="codeInput"
                type="text"
                inputmode="numeric"
                maxlength="6"
                spellcheck="false"
                placeholder="请输入 6 位数字验证码"
                :value="code"
                :aria-invalid="secretError ? 'true' : undefined"
                :aria-describedby="secretError ? 'login-secret-error' : undefined"
                @input="onCodeInput"
              >
            </div>
            <div v-if="view === 'register' || mode === 'password'" class="login-field">
              <label for="login-password">密码</label>
              <div class="login-input-action">
                <input
                  id="login-password"
                  ref="passwordInput"
                  v-model="password"
                  :type="passwordVisible ? 'text' : 'password'"
                  maxlength="72"
                  :placeholder="view === 'register' ? '请设置登录密码' : '请输入账号密码'"
                  :aria-invalid="secretError ? 'true' : undefined"
                  :aria-describedby="secretError ? 'login-secret-error' : undefined"
                  @input="secretError = ''"
                >
                <button
                  class="login-eye"
                  type="button"
                  :aria-label="passwordVisible ? '隐藏密码' : '显示密码'"
                  :aria-pressed="passwordVisible"
                  @click="passwordVisible = !passwordVisible"
                ><CatalogIcon :name="passwordVisible ? 'eye-off' : 'eye'" /></button>
              </div>
            </div>
          </div>

          <p v-if="secretError" id="login-secret-error" class="login-error" role="alert">{{ secretError }}</p>
          <p v-if="requestError" class="login-error login-request-error" role="alert">{{ requestError }}</p>
          <div v-if="submitLimit && retryRemaining" id="login-rate-limit" class="login-error login-request-error">
            <p class="login-error" role="alert">{{ submitLimit.message }}</p>
            <span>{{ retryRemaining }} 秒后可重试。</span>
          </div>
          <button class="login-submit" type="submit" :disabled="busy || retryRemaining > 0">{{ submitLabel }}</button>
          <p v-if="view === 'login'" class="login-switch">
            还没有账号？<button class="login-switch-link" type="button" @click="switchView('register')">注册</button>
          </p>
          <p v-else class="login-switch">
            已有账号？<button class="login-switch-link" type="button" @click="switchView('login')">登录</button>
          </p>
        </form>
      </div>
    </div>
  </dialog>
  <CaptchaDialog ref="captchaDialog" />
</template>
