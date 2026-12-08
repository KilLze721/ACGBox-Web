import type { CatalogKind } from '@/api/catalog'
import { requestWeb } from '@/api/session'

// 评论按作品类型与作品 ID 归属，动画和书籍的同编号作品互相独立。
export interface CommentRow {
  id: string
  authorId: string
  username: string
  nickname: string | null
  avatarUrl: string | null
  content: string
  createdAt: string
  likeCount: number
  // 游客为 false，登录后按本人；服务端点赞存储不可用时为 null，表示状态未知。
  likedByMe: boolean | null
}

export interface CommentLikeState {
  likeCount: number
  likedByMe: boolean
}

export interface CommentPage {
  rows: CommentRow[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

function commentTargetType(kind: CatalogKind) {
  return kind === 'anime' ? 'ANIME' : 'BOOK'
}

// 评论 ID 与作者 ID 是 bigint：只按十进制字符串读取和比较，避免数值转换丢精度。
function readBigintText(value: unknown) {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^\d+$/.test(text) ? text : ''
}

function readRow(value: unknown): CommentRow {
  const row = value as Record<string, unknown> | null
  const id = readBigintText(row?.id)
  const authorId = readBigintText(row?.authorId)
  const nickname = row?.nickname ?? null
  const avatarUrl = row?.avatarUrl ?? null
  const likeCount = row?.likeCount
  const likedByMe = row?.likedByMe
  const valid = Boolean(id) && Boolean(authorId) &&
    typeof row?.username === 'string' && row.username.length > 0 &&
    (nickname === null || typeof nickname === 'string') &&
    (avatarUrl === null || typeof avatarUrl === 'string') &&
    typeof row?.content === 'string' && row.content.length > 0 &&
    typeof row?.createdAt === 'string' && row.createdAt.length > 0 &&
    Number.isInteger(likeCount) && (likeCount as number) >= 0 &&
    (likedByMe === null || typeof likedByMe === 'boolean')
  if (!valid) throw new Error('评论服务返回异常，请稍后重试。')
  return {
    id,
    authorId,
    username: row!.username as string,
    nickname: nickname as string | null,
    avatarUrl: avatarUrl as string | null,
    content: row!.content as string,
    createdAt: row!.createdAt as string,
    likeCount: likeCount as number,
    likedByMe: likedByMe as boolean | null,
  }
}

function readPage(value: unknown): CommentPage {
  const data = value as Record<string, unknown> | null
  const rows = data?.rows
  const valid = Array.isArray(rows) &&
    Number.isInteger(data?.total) && (data!.total as number) >= 0 &&
    Number.isInteger(data?.page) && (data!.page as number) >= 1 &&
    Number.isInteger(data?.pageSize) && (data!.pageSize as number) > 0 &&
    Number.isInteger(data?.totalPages) && (data!.totalPages as number) >= 0
  if (!valid) throw new Error('评论服务返回异常，请稍后重试。')
  return {
    rows: rows.map(readRow),
    total: data!.total as number,
    page: data!.page as number,
    pageSize: data!.pageSize as number,
    totalPages: data!.totalPages as number,
  }
}

// 公开列表只读取公开内容；登录后携带令牌，服务端据此返回本人的点赞状态。
export async function getComments(
  kind: CatalogKind,
  targetId: number,
  page: number,
  signal: AbortSignal,
  token: string | null = null,
) {
  const params = new URLSearchParams({
    targetType: commentTargetType(kind),
    targetId: String(targetId),
    page: String(page),
  })
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const data = await requestWeb<unknown>(`catalog/comments?${params}`, {
    signal,
    cache: 'no-store',
    headers,
  }, '评论')
  return readPage(data)
}

// 发表评论由公开站令牌识别账号，正文原样提交，两端空白由服务端裁剪。
export async function createComment(
  token: string,
  kind: CatalogKind,
  targetId: number,
  content: string,
  signal: AbortSignal,
) {
  const data = await requestWeb<unknown>('account/comments', {
    method: 'POST',
    signal,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ targetType: commentTargetType(kind), targetId, content }),
  }, '评论')
  return readRow(data)
}

// 删除只允许作者本人，权限最终以服务端返回为准。
export async function deleteComment(token: string, commentId: string, signal: AbortSignal) {
  await requestWeb<null>(`account/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
    signal,
    cache: 'no-store',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }, '评论')
}

// 点赞显式提交 liked：true 表示赞，false 表示取消；成功后以服务端回执为准。
export async function likeComment(
  token: string,
  commentId: string,
  liked: boolean,
  signal: AbortSignal,
) {
  const data = await requestWeb<unknown>(`account/comments/${encodeURIComponent(commentId)}/like`, {
    method: 'PUT',
    signal,
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ liked }),
  }, '点赞')
  const result = data as Record<string, unknown> | null
  const likeCount = result?.likeCount
  const likedByMe = result?.likedByMe
  if (!Number.isInteger(likeCount) || (likeCount as number) < 0 || typeof likedByMe !== 'boolean')
    throw new Error('点赞服务返回异常，请稍后重试。')
  return { likeCount: likeCount as number, likedByMe } satisfies CommentLikeState
}
