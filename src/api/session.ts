// 公开站登录接口沿用同源 /api 代理和统一 Result，只有业务 code 为 200 才算成功。
// 角色取服务端返回的真实账号角色，公开站令牌与管理端令牌仍然相互独立。
export type SessionRole = 'USER' | 'EDITOR' | 'ADMIN'

export interface LoginResult {
  token: string
  expiresIn: number
  id: number
  username: string
  role: SessionRole
}

interface WebResult<T> {
  code: number
  message?: string
  data?: T | null
}

export type CaptchaScene = 'registerCode' | 'loginCode' | 'passwordRetry' | 'loginCodeRetry' | 'registerCodeRetry'

// 登录弹窗每次关闭都把结果交回页面：取消或未成功登录时，页面应丢弃待续接动作。
export interface LoginOutcome {
  attempt: number
  status: 'signed-in' | 'cancelled'
}

export interface CaptchaProof {
  captchaTicket: string
}

// 天爱 Web SDK 1.5.6 使用的原生滑块载荷，图片由站内服务内联返回。
export interface CaptchaChallenge {
  id: string
  type: 'SLIDER'
  backgroundImage: string
  templateImage: string
  backgroundImageWidth: number
  backgroundImageHeight: number
  templateImageWidth: number
  templateImageHeight: number
}

// 天爱回调中的手势采样与图片尺寸使用同一套原生类型。
export interface CaptchaTrack {
  bgImageWidth: number
  bgImageHeight: number
  templateImageWidth: number
  templateImageHeight: number
  startTime: number
  stopTime: number
  trackList: { x: number; y: number; type: string; t: number }[]
}

export const authCodes = {
  credentialsInvalid: 500,
  rateLimited: 429,
  captchaRequired: 4601,
  captchaInvalid: 4602,
  captchaUnavailable: 4603,
} as const

// 保留业务码和限流秒数，由弹窗按当前操作展示反馈。
export class WebAuthError extends Error {
  constructor(message: string, readonly code: number, readonly retryAfterSeconds?: number) {
    super(message)
  }
}

// 普通业务错误在 HTTP 200 中返回，验证码提交限流也会使用 HTTP 429。
export async function requestWeb<T>(path: string, options: RequestInit & { signal: AbortSignal }, label: string): Promise<T | null> {
  let response: Response
  try {
    response = await fetch(`/api/web/${path}`, options)
  } catch (error) {
    // 主动取消交给调用方处理，其余失败按网络异常提示。
    if (options.signal.aborted) throw error
    throw new Error('网络异常，请检查网络连接后重试。')
  }
  const limited = response.status === authCodes.rateLimited
  if (response.status === 401) throw new WebAuthError(`${label}服务暂时不可用，请稍后重试。`, 401)
  if (!response.ok && !limited) throw new Error(`${label}服务暂时不可用，请稍后重试。`)

  let result: WebResult<T & { retryAfterSeconds?: number }> | null = null
  try {
    result = await response.json() as WebResult<T & { retryAfterSeconds?: number }>
  } catch {
    if (!limited) throw new Error(`${label}服务返回异常，请稍后重试。`)
  }
  if (limited || result?.code === authCodes.rateLimited)
    throw new WebAuthError(result?.message?.trim() || '操作过于频繁，请稍后再试。', authCodes.rateLimited, result?.data?.retryAfterSeconds)
  if (!result || typeof result.code !== 'number') throw new Error(`${label}服务返回异常，请稍后重试。`)
  if (result.code !== 200) throw new WebAuthError(result.message?.trim() || '操作失败，请稍后重试。', result.code)
  return result.data ?? null
}

function postWeb<T>(path: string, body: object, signal: AbortSignal, label = '登录') {
  return requestWeb<T>(path, {
    method: 'POST',
    signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, label)
}

// 只在确有验证需求时读取配置，只有服务端明确关闭才沿用无票据流程。
export async function getCaptchaConfig(signal: AbortSignal) {
  const config = await requestWeb<{ enabled: boolean }>('auth/captcha-config', {
    signal,
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  }, '人机验证')
  if (typeof config?.enabled === 'boolean') return config.enabled
  throw new Error('人机验证配置不可用，请稍后重试。')
}

export async function getCaptchaChallenge(scene: CaptchaScene, signal: AbortSignal) {
  const params = new URLSearchParams({ scene })
  const challenge = await requestWeb<CaptchaChallenge>(`auth/captcha/challenge?${params}`, {
    signal,
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  }, '人机验证')
  const raster = /^data:image\/(?:png|jpe?g|webp);base64,/i
  if (challenge?.type !== 'SLIDER' || !challenge.id ||
    !raster.test(challenge.backgroundImage) || !raster.test(challenge.templateImage)) {
    throw new Error('滑块图片暂不可用，请更换拼图。')
  }
  return challenge
}

// SDK 鼠标和触摸采样使用页面坐标，服务端校验要求以本次按下点为原点。
export async function verifyCaptcha(id: string, data: CaptchaTrack, signal: AbortSignal) {
  const origin = data.trackList[0]
  const track = origin ? {
    ...data,
    trackList: data.trackList.map((point) => ({ ...point, x: point.x - origin.x, y: point.y - origin.y })),
  } : data
  const proof = await postWeb<CaptchaProof>('auth/captcha/verify', { id, data: track }, signal, '人机验证')
  if (typeof proof?.captchaTicket !== 'string' || !proof.captchaTicket)
    throw new Error('人机验证结果不可用，请更换拼图。')
  return { captchaTicket: proof.captchaTicket }
}

// 密码按提交原值传递，不移除空格也不转换大小写。
export async function loginWithPassword(email: string, password: string, signal: AbortSignal, proof?: CaptchaProof) {
  const result = await postWeb<LoginResult>('login/email-password', { email, password, ...proof }, signal)
  if (!result) throw new Error('登录服务返回异常，请稍后重试。')
  return result
}

// 未知邮箱或不符合登录资格的账号同样返回受理，前端提示不能透露账号是否存在。
export function sendLoginCode(email: string, signal: AbortSignal, proof?: CaptchaProof) {
  return postWeb<null>('login/email-code/send', { email, ...proof }, signal)
}

export async function loginWithCode(email: string, verificationCode: string, signal: AbortSignal, proof?: CaptchaProof) {
  const result = await postWeb<LoginResult>('login/email-code', { email, verificationCode, ...proof }, signal)
  if (!result) throw new Error('登录服务返回异常，请稍后重试。')
  return result
}

// 注册验证码与登录验证码使用不同用途，受理结果同样不能透露邮箱是否已注册。
export function sendRegisterCode(email: string, signal: AbortSignal, proof?: CaptchaProof) {
  return postWeb<null>('register/email-code/send', { email, ...proof }, signal, '注册')
}

// 注册成功返回与登录相同的 LoginResult，用户名由后端从账号编号生成。
export async function registerAccount(
  email: string,
  verificationCode: string,
  password: string,
  signal: AbortSignal,
  proof?: CaptchaProof,
) {
  const result = await postWeb<LoginResult>(
    'register',
    { email, verificationCode, password, ...proof },
    signal,
    '注册',
  )
  if (!result) throw new Error('注册服务返回异常，请稍后重试。')
  return result
}
