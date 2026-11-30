// 腾讯云组件按需加载。载入失败后清除缓存，允许用户手动重试。
const sdkUrl = 'https://turing.captcha.qcloud.com/TJCaptcha.js'
export const captchaUnavailable = '人机验证暂时不可用，请稍后重试。'

interface TencentCaptchaResult {
  ret: number
  ticket?: string
  randstr?: string
  errorCode?: number
}

interface TencentCaptchaWidget {
  show(): void
  destroy(): void
}

type TencentCaptchaConstructor = new (
  target: HTMLElement,
  appId: string,
  callback: (result: TencentCaptchaResult) => void,
  options: { type: 'embed'; userLanguage: string; showFn: () => void },
) => TencentCaptchaWidget

const host = window as Window & { TencentCaptcha?: TencentCaptchaConstructor }
let sdk: Promise<TencentCaptchaConstructor> | undefined

export function loadTencentCaptcha(): Promise<TencentCaptchaConstructor> {
  if (host.TencentCaptcha) return Promise.resolve(host.TencentCaptcha)
  return sdk ??= new Promise<TencentCaptchaConstructor>((resolve, reject) => {
    const script = document.createElement('script')
    const timer = window.setTimeout(fail, 12_000)

    function fail() {
      window.clearTimeout(timer)
      script.remove()
      reject(new Error(captchaUnavailable))
    }

    script.src = sdkUrl
    script.async = true
    script.onload = () => {
      if (!host.TencentCaptcha) {
        fail()
        return
      }
      window.clearTimeout(timer)
      resolve(host.TencentCaptcha)
    }
    script.onerror = fail
    document.head.append(script)
  }).catch((error: unknown) => {
    sdk = undefined
    throw error
  })
}
