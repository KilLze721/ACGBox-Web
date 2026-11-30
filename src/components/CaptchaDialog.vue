<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { captchaUnavailable, loadTencentCaptcha } from '@/api/captcha'
import type { CaptchaProof } from '@/api/session'
import CatalogIcon from '@/components/CatalogIcon.vue'

const dialog = ref<HTMLDialogElement>()
const mount = ref<HTMLElement>()
const ready = ref(false)
let cancel: (() => void) | undefined

// 嵌入同站模态弹窗，让验证码和键盘焦点留在原生弹窗的顶层。
function challenge(sceneId: string, signal: AbortSignal): Promise<CaptchaProof | null> {
  const modal = dialog.value
  const target = mount.value
  if (!modal || !target || signal.aborted) return Promise.resolve(null)

  ready.value = false
  modal.showModal()
  return new Promise((resolve, reject) => {
    let widget: InstanceType<Awaited<ReturnType<typeof loadTencentCaptcha>>> | undefined
    let finished = false

    const finish = (proof: CaptchaProof | null, error?: unknown) => {
      if (finished) return
      finished = true
      cancel = undefined
      signal.removeEventListener('abort', stop)
      window.clearTimeout(timer)
      try {
        widget?.destroy()
      } catch {
        // 即使供应商组件清理失败，弹窗仍会关闭并移除内嵌内容。
      }
      target.replaceChildren()
      modal.close()
      if (error) reject(error)
      else resolve(proof)
    }
    const timer = window.setTimeout(() => finish(null, new Error(captchaUnavailable)), 18_000)
    const stop = () => finish(null)
    cancel = stop
    signal.addEventListener('abort', stop, { once: true })

    void loadTencentCaptcha().then((TencentCaptcha) => {
      if (finished) return
      widget = new TencentCaptcha(target, sceneId, (result) => {
        if (result.ret === 2) finish(null)
        else if (result.ret === 0 && !result.errorCode && result.ticket &&
          !result.ticket.startsWith('trerror_') && result.randstr) {
          finish({ captchaTicket: result.ticket, captchaRandstr: result.randstr })
        } else finish(null, new Error(captchaUnavailable))
      }, {
        type: 'embed',
        userLanguage: 'zh-cn',
        showFn: () => {
          if (finished) return
          window.clearTimeout(timer)
          ready.value = true
        },
      })
      if (!finished) widget.show()
    }).catch(() => finish(null, new Error(captchaUnavailable)))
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
      <p v-if="!ready" class="login-code-note" role="status">正在加载验证…</p>
      <div ref="mount" class="captcha-mount"></div>
    </div>
  </dialog>
</template>
