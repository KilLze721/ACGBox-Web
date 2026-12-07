import { collectionStatuses } from '@/api/collection'
import type { CollectionStatus } from '@/api/collection'
import { requestWeb } from '@/api/session'

// 公开个人主页与收藏列表沿用用户端接口文档的枚举和分页字段。
export type PublicTargetType = 'ANIME' | 'BOOK'

export interface PublicUserProfile {
  username: string
  nickname: string | null
  avatarUrl: string | null
  bio: string | null
}

export interface CollectionRow {
  targetType: PublicTargetType
  targetId: number
  name: string | null
  coverUrl: string | null
  status: CollectionStatus
  rating: number | null
  createdAt: string
  available: boolean
}

export interface CollectionPageData {
  visible: true
  rows: CollectionRow[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

// 私密时只返回 visible:false，不带条目、总数与统计。
export type CollectionList = CollectionPageData | { visible: false }

export interface CollectionQuery {
  page: number
  targetType?: PublicTargetType
  status?: CollectionStatus
}

const targetTypes = new Set<string>(['ANIME', 'BOOK'])
const statusValues = new Set<string>(collectionStatuses)
// 账号不存在或已禁用按契约返回业务错误，页面需要与普通业务错误区分。
const unavailableMessages = new Set(['用户不存在或已被禁用', '用户不存在', '已被禁用'])

export class AccountUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountUnavailableError'
  }
}

function collectionQuery(query: CollectionQuery) {
  const params = new URLSearchParams({ page: String(query.page) })
  if (query.targetType) params.set('targetType', query.targetType)
  if (query.status) params.set('status', query.status)
  return params.toString()
}

function readProfile(value: unknown): PublicUserProfile {
  const data = value as Record<string, unknown> | null
  const nickname = data?.nickname ?? null
  const avatarUrl = data?.avatarUrl ?? null
  const bio = data?.bio ?? null
  const valid = typeof data?.username === 'string' && data.username.length > 0 &&
    (nickname === null || typeof nickname === 'string') &&
    (avatarUrl === null || typeof avatarUrl === 'string') &&
    (bio === null || typeof bio === 'string')
  if (!valid) throw new Error('用户资料服务返回异常，请稍后重试。')
  return {
    username: data!.username as string,
    nickname: nickname as string | null,
    avatarUrl: avatarUrl as string | null,
    bio: bio as string | null,
  }
}

function readRow(value: unknown): CollectionRow {
  const row = value as Record<string, unknown> | null
  const name = row?.name ?? null
  const coverUrl = row?.coverUrl ?? null
  const rating = row?.rating ?? null
  const valid = targetTypes.has(String(row?.targetType)) &&
    Number.isInteger(row?.targetId) && (row!.targetId as number) > 0 &&
    (name === null || typeof name === 'string') &&
    (coverUrl === null || typeof coverUrl === 'string') &&
    statusValues.has(String(row?.status)) &&
    (rating === null || (Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 10)) &&
    typeof row?.createdAt === 'string' && (row.createdAt as string).length > 0 &&
    typeof row?.available === 'boolean'
  if (!valid) throw new Error('收藏列表服务返回异常，请稍后重试。')
  return {
    targetType: row!.targetType as PublicTargetType,
    targetId: row!.targetId as number,
    name: name as string | null,
    coverUrl: coverUrl as string | null,
    status: row!.status as CollectionStatus,
    rating: rating as number | null,
    createdAt: row!.createdAt as string,
    available: row!.available as boolean,
  }
}

function readList(value: unknown): CollectionList {
  const data = value as Record<string, unknown> | null
  if (data?.visible === false) return { visible: false }
  const rows = data?.rows
  const valid = data?.visible === true && Array.isArray(rows) &&
    Number.isInteger(data.total) && (data.total as number) >= 0 &&
    Number.isInteger(data.page) && (data.page as number) >= 1 &&
    Number.isInteger(data.pageSize) && (data.pageSize as number) > 0 &&
    Number.isInteger(data.totalPages) && (data.totalPages as number) >= 0
  if (!valid) throw new Error('收藏列表服务返回异常，请稍后重试。')
  return {
    visible: true,
    rows: rows.map(readRow),
    total: data!.total as number,
    page: data!.page as number,
    pageSize: data!.pageSize as number,
    totalPages: data!.totalPages as number,
  }
}

// 公开用户接口对未知用户返回 404，需要与网络失败区分，因此单独读取状态码。
async function requestPublic<T>(path: string, signal: AbortSignal): Promise<T | null> {
  let response: Response
  try {
    response = await fetch(`/api/web/${path}`, { signal, headers: { Accept: 'application/json' } })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('网络异常，请检查网络连接后重试。')
  }
  if (response.status === 404) return null
  if (!response.ok) throw new Error('用户服务暂时不可用，请稍后重试。')
  let result: { code: number; message?: string; data?: T }
  try {
    result = await response.json() as { code: number; message?: string; data?: T }
  } catch {
    throw new Error('用户服务暂时不可用，请稍后重试。')
  }
  if (typeof result.code !== 'number') throw new Error('用户服务暂时不可用，请稍后重试。')
  if (result.code !== 200) {
    const message = result.message?.trim() ?? ''
    // 只为契约中的账号不可用提示统一整页处理，其他业务错误保留原提示。
    if (unavailableMessages.has(message)) throw new AccountUnavailableError(message)
    throw new Error(message || '用户服务暂时不可用，请稍后重试。')
  }
  if (result.data == null) throw new Error('用户服务暂时不可用，请稍后重试。')
  return result.data
}

export async function getPublicUserProfile(userId: string, signal: AbortSignal) {
  const data = await requestPublic<unknown>(`users/${encodeURIComponent(userId)}/profile`, signal)
  return data === null ? null : readProfile(data)
}

// 公开视角不携带令牌，即使本地有登录态也只走公开数据。
export async function getPublicCollections(userId: string, query: CollectionQuery, signal: AbortSignal) {
  const data = await requestPublic<unknown>(
    `users/${encodeURIComponent(userId)}/collections?${collectionQuery(query)}`,
    signal,
  )
  return data === null ? null : readList(data)
}

// 本人列表由令牌定位，不接收 userId。
export async function getOwnCollections(token: string, query: CollectionQuery, signal: AbortSignal) {
  const data = await requestWeb<unknown>(`account/collections?${collectionQuery(query)}`, {
    signal,
    cache: 'no-store',
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  }, '收藏列表')
  return readList(data)
}
