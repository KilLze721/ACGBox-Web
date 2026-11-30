import type { CaptchaChallenge, CaptchaTrack } from '@/api/session'

export const captchaUnavailable = '人机验证暂时不可用，请稍后重试。'

interface SliderOptions {
  bindEl: string
  requestCaptchaData(): Promise<{ code: 200; data: CaptchaChallenge }>
  validCaptcha(id: string, data: CaptchaTrack): void
  onReady(): void
  onError(error: unknown): void
}

interface SliderWidget {
  init(): void
  destroyWindow(): void
}

type SliderConstructor = new (
  options: SliderOptions,
  style: { logoUrl: null; i18n: { slider_title: string } },
) => SliderWidget

const host = window as Window & { TAC?: SliderConstructor }
let sdk: Promise<SliderConstructor> | undefined

// 只从本站加载锁定版本的天爱资源，失败时可重新加载。
export function loadSlider(): Promise<SliderConstructor> {
  return sdk ??= new Promise<SliderConstructor>((resolve, reject) => {
    const script = document.createElement('script')
    const style = document.createElement('link')
    const timer = window.setTimeout(fail, 12_000)
    const base = `${import.meta.env.BASE_URL}tac/`
    let loaded = 0

    function fail() {
      window.clearTimeout(timer)
      script.remove()
      style.remove()
      reject(new Error(captchaUnavailable))
    }

    function done() {
      if (++loaded !== 2) return
      if (!host.TAC) {
        fail()
        return
      }
      window.clearTimeout(timer)
      resolve(host.TAC)
    }

    script.src = `${base}js/tac.min.js`
    script.async = true
    style.href = `${base}css/tac.css`
    style.rel = 'stylesheet'
    script.onload = style.onload = done
    script.onerror = style.onerror = fail
    document.head.append(style, script)
  }).catch((error: unknown) => {
    sdk = undefined
    throw error
  })
}
