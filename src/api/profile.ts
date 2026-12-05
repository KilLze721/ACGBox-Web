import { requestWeb } from '@/api/session'

export interface PublicProfile {
  username: string
  nickname: string | null
  bio: string | null
  avatarUrl: string | null
  maskedEmail: string | null
  emailVerified: boolean
}

export type ProfileAvatarAction =
  | { kind: 'KEEP' | 'RESET' }
  | { kind: 'REPLACE'; file: File }

export interface ProfileDraft {
  nickname: string
  bio: string
  avatar: ProfileAvatarAction
}

// 当前账号由公开站令牌识别，表单只发送可编辑资料与裁剪后的文件。
async function requestProfile(token: string, signal: AbortSignal, body?: Blob) {
  const profile = await requestWeb<PublicProfile>('account/profile', {
    signal,
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    body,
  }, '个人资料')
  if (!profile) throw new Error('个人资料服务返回异常，请稍后重试。')
  return profile
}

export function getProfile(token: string, signal: AbortSignal) {
  return requestProfile(token, signal)
}

export function saveProfile(token: string, draft: ProfileDraft, signal: AbortSignal) {
  // 原生 FormData 会把正文的 LF 转成 CRLF，导致服务端按码点多计一个字符。
  const boundary = `acgbox-${Array.from(crypto.getRandomValues(new Uint32Array(4)),
    (word) => word.toString(16).padStart(8, '0')).join('')}`
  const field = (name: string, value: string) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
  const parts: BlobPart[] = [
    field('nickname', draft.nickname),
    field('bio', draft.bio),
    field('avatarAction', draft.avatar.kind),
  ]
  if (draft.avatar.kind === 'REPLACE') {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="avatar.png"\r\n` +
      'Content-Type: image/png\r\n\r\n', draft.avatar.file, '\r\n')
  }
  parts.push(`--${boundary}--\r\n`)
  const body = new Blob(parts, { type: `multipart/form-data; boundary=${boundary}` })
  return requestProfile(token, signal, body)
}

// 收藏可见性单独读写，使用当前公开站会话，与头像表单无关。
export async function requestCollectionVisibility(token: string, signal: AbortSignal, collectionPublic?: boolean) {
  const saving = collectionPublic !== undefined
  const result = await requestWeb<{ collectionPublic: boolean }>('account/collection-visibility', {
    signal,
    method: saving ? 'POST' : 'GET',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(saving ? { 'Content-Type': 'application/json' } : {}),
    },
    body: saving ? JSON.stringify({ collectionPublic }) : undefined,
  }, '隐私设置')
  if (typeof result?.collectionPublic !== 'boolean') throw new Error('隐私设置服务返回异常，请稍后重试。')
  return result.collectionPublic
}
