<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { captchaUnavailable, loadSlider } from '@/api/captcha'
import { authCodes, getCaptchaChallenge, verifyCaptcha, WebAuthError } from '@/api/session'
import type { CaptchaProof, CaptchaScene } from '@/api/session'
import CatalogIcon from '@/components/CatalogIcon.vue'

const dialog = ref<HTMLDialogElement>()
const state = ref<'loading' | 'ready' | 'verifying' | 'error'>('loading')
const feedback = ref('')
const challengeReason = ref('')
let cancel: (() => void) | undefined
let refresh: (() => void) | undefined

// 每次更换拼图都取消旧请求，SDK 只采集轨迹，站内接口负责验码。
async function challenge(scene: CaptchaScene, signal: AbortSignal, reason: string): Promise<CaptchaProof | null> {
  const modal = dialog.value
  if (!modal || signal.aborted) return null

  // 先渲染提示，再打开模态，让读屏软件能够读到触发验证的原因。
  challengeReason.value = reason
  await nextTick()
  if (signal.aborted) return null
  modal.showModal()
  return new Promise((resolve) => {
    let widget: InstanceType<Awaited<ReturnType<typeof loadSlider>>> | undefined
    let attempt: AbortController | undefined
    const clearAttempt = () => {
      attempt?.abort()
      widget?.destroyWindow()
      widget = undefined
    }
    const finish = (proof: CaptchaProof | null) => {
      clearAttempt()
      cancel = undefined
      refresh = undefined
      signal.removeEventListener('abort', stop)
      modal.close()
      resolve(proof)
    }
    const stop = () => finish(null)
    cancel = stop
    signal.addEventListener('abort', stop, { once: true })

    refresh = () => {
      clearAttempt()
      attempt = new AbortController()
      const current = attempt.signal
      feedback.value = ''
      state.value = 'loading'
      const fail = (error: unknown) => {
        if (current.aborted) return
        feedback.value = error instanceof WebAuthError && error.code === authCodes.captchaInvalid
          ? '验证未通过或已过期，请更换拼图。'
          : error instanceof Error ? error.message : captchaUnavailable
        state.value = 'error'
        clearAttempt()
      }
      void loadSlider().then((Slider) => {
        if (current.aborted) return
        widget = new Slider({
          bindEl: '#login-captcha-mount',
          requestCaptchaData: async () => {
            const payload = await getCaptchaChallenge(scene, current)
            return { code: 200, data: payload }
          },
          onReady: () => { if (!current.aborted) state.value = 'ready' },
          validCaptcha: (id, data) => {
            if (current.aborted || state.value !== 'ready') return
            state.value = 'verifying'
            void verifyCaptcha(id, data, current).then((proof) => {
              if (!current.aborted) finish(proof)
            }).catch(fail)
          },
          onError: fail,
        }, { logoUrl: null, i18n: { slider_title: '拖动滑块完成拼图' } })
        widget.init()
      }).catch(fail)
    }
    refresh()
  })
}

onBeforeUnmount(() => cancel?.())
defineExpose({ challenge })

// 等原生关闭请求处理完再收起验证层，避免一次 Escape 继续关闭底层登录框。
function handleNativeCancel() {
  const stop = cancel
  if (stop) window.setTimeout(stop, 0)
}
</script>

<template>
  <dialog
    ref="dialog"
    class="login-dialog captcha-dialog"
    aria-labelledby="captcha-title"
    :aria-describedby="challengeReason ? 'captcha-reason' : undefined"
    @keydown.esc.stop.prevent="cancel?.()"
    @cancel.prevent="handleNativeCancel"
  >
    <div class="login-head">
      <h2 id="captcha-title">人机验证</h2>
      <button class="login-close" type="button" aria-label="取消人机验证" autofocus @click="cancel?.()">
        <CatalogIcon name="close" />
      </button>
    </div>
    <div class="captcha-body">
      <p v-if="challengeReason" id="captcha-reason" class="login-error">{{ challengeReason }}</p>
      <div id="login-captcha-mount" class="captcha-mount" :aria-busy="state === 'loading' || state === 'verifying'"></div>
      <p v-if="state === 'error'" class="login-error captcha-feedback" role="alert">{{ feedback }}</p>
      <p v-else class="login-code-note captcha-feedback" role="status">
        {{ state === 'loading' ? '正在加载拼图…' : state === 'verifying' ? '正在验证…' : '' }}
      </p>
      <button class="login-switch-link captcha-refresh" type="button" :disabled="state === 'verifying'" @click="refresh?.()">更换拼图</button>
    </div>
  </dialog>
</template>
