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

// 参数校验失败和业务失败同样返回 HTTP 200，因此必须读取 code 判断结果。
// 路径相对 /api/web/，label 只用于传输层失败时区分登录或注册。
async function postWeb<T>(path: string, body: object, signal: AbortSignal, label = '登录'): Promise<T | null> {
  let response: Response
  try {
    response = await fetch(`/api/web/${path}`, {
      method: 'POST',
      signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch (error) {
    // 主动取消交给调用方处理，其余失败按网络异常提示。
    if (signal.aborted) throw error
    throw new Error('网络异常，请检查网络连接后重试。')
  }
  if (!response.ok) throw new Error(`${label}服务暂时不可用，请稍后重试。`)

  let result: WebResult<T>
  try {
    result = await response.json() as WebResult<T>
  } catch {
    throw new Error(`${label}服务返回异常，请稍后重试。`)
  }
  if (result.code !== 200) throw new Error(result.message?.trim() || '操作失败，请稍后重试。')
  return result.data ?? null
}

// 密码按提交原值传递，不移除空格也不转换大小写。
export async function loginWithPassword(email: string, password: string, signal: AbortSignal) {
  const result = await postWeb<LoginResult>('login/email-password', { email, password }, signal)
  if (!result) throw new Error('登录服务返回异常，请稍后重试。')
  return result
}

// 未知邮箱或不符合登录资格的账号同样返回受理，前端提示不能透露账号是否存在。
export function sendLoginCode(email: string, signal: AbortSignal) {
  return postWeb<null>('login/email-code/send', { email }, signal)
}

export async function loginWithCode(email: string, verificationCode: string, signal: AbortSignal) {
  const result = await postWeb<LoginResult>('login/email-code', { email, verificationCode }, signal)
  if (!result) throw new Error('登录服务返回异常，请稍后重试。')
  return result
}

// 注册验证码与登录验证码使用不同用途，受理结果同样不能透露邮箱是否已注册。
export function sendRegisterCode(email: string, signal: AbortSignal) {
  return postWeb<null>('register/email-code/send', { email }, signal, '注册')
}

// 注册成功返回与登录相同的 LoginResult，用户名由后端从账号编号生成。
export async function registerAccount(
  email: string,
  verificationCode: string,
  password: string,
  signal: AbortSignal,
) {
  const result = await postWeb<LoginResult>(
    'register',
    { email, verificationCode, password },
    signal,
    '注册',
  )
  if (!result) throw new Error('注册服务返回异常，请稍后重试。')
  return result
}
