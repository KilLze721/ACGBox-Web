import { requestWeb } from '@/api/session'
import type { CatalogKind } from '@/api/catalog'

// 收藏状态、作品类型和评分范围沿用用户端接口文档的枚举，前端只按契约传值。
export const collectionStatuses = ['WANT', 'DOING', 'DONE', 'ON_HOLD', 'DROPPED'] as const
export type CollectionStatus = (typeof collectionStatuses)[number]
export type CollectionTargetType = 'ANIME' | 'BOOK'

export interface CollectionState {
  status: CollectionStatus | null
  rating: number | null
}

export interface RatingSummary {
  average: number | null
  count: number
  distribution: number[]
}

export function collectionTargetType(kind: CatalogKind): CollectionTargetType {
  return kind === 'anime' ? 'ANIME' : 'BOOK'
}

// 目录、详情与个人主页共用同一组收藏状态文案，动画和书籍都按「看」表达。
export const collectionStatusLabels: Record<CollectionStatus, string> = {
  WANT: '想看',
  DOING: '在看',
  DONE: '看过',
  ON_HOLD: '搁置',
  DROPPED: '抛弃',
}

function isStatus(value: unknown): value is CollectionStatus {
  return typeof value === 'string' && (collectionStatuses as readonly string[]).includes(value)
}

// 状态只接受契约枚举或 null，评分只接受 1 至 10 的整数或 null。
function readState(value: { status?: unknown; rating?: unknown } | null): CollectionState {
  const status = value?.status ?? null
  const rating = value?.rating ?? null
  const valid = (status === null || isStatus(status)) &&
    (rating === null || (Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 10))
  if (!valid) throw new Error('收藏服务返回异常，请稍后重试。')
  return { status: status as CollectionStatus | null, rating: rating as number | null }
}

function targetQuery(kind: CatalogKind, targetId: number) {
  return new URLSearchParams({ targetType: collectionTargetType(kind), targetId: String(targetId) })
}

function authHeaders(token: string) {
  return { Accept: 'application/json', Authorization: `Bearer ${token}` }
}

// 本人收藏状态由公开站令牌识别，不传账号 ID；未收藏时两项均为 null。
export async function getCollection(token: string, kind: CatalogKind, targetId: number, signal: AbortSignal) {
  const state = await requestWeb<{ status?: unknown; rating?: unknown }>(
    `account/collection?${targetQuery(kind, targetId)}`,
    { signal, cache: 'no-store', headers: authHeaders(token) },
    '收藏',
  )
  return readState(state)
}

// 状态为 null 表示取消收藏，服务端返回最终的收藏与评分。
export async function saveCollectionStatus(
  token: string,
  kind: CatalogKind,
  targetId: number,
  status: CollectionStatus | null,
  signal: AbortSignal,
) {
  const state = await requestWeb<{ status?: unknown; rating?: unknown }>('account/collection/status', {
    method: 'POST',
    signal,
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetType: collectionTargetType(kind), targetId, status }),
  }, '收藏')
  if (!state) throw new Error('收藏服务返回异常，请稍后重试。')
  return readState(state)
}

// 评分显式传 null 表示清除，不使用 0 分占位。
export async function saveCollectionRating(
  token: string,
  kind: CatalogKind,
  targetId: number,
  rating: number | null,
  signal: AbortSignal,
) {
  const state = await requestWeb<{ status?: unknown; rating?: unknown }>('account/collection/rating', {
    method: 'POST',
    signal,
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetType: collectionTargetType(kind), targetId, rating }),
  }, '评分')
  if (!state) throw new Error('评分服务返回异常，请稍后重试。')
  return readState(state)
}

// 目录的收藏编辑一次提交状态与评分：两项均为 null 表示取消收藏。
export async function saveCollection(
  token: string,
  kind: CatalogKind,
  targetId: number,
  status: CollectionStatus | null,
  rating: number | null,
  signal: AbortSignal,
) {
  const state = await requestWeb<{ status?: unknown; rating?: unknown }>('account/collection/save', {
    method: 'POST',
    signal,
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetType: collectionTargetType(kind), targetId, status, rating }),
  }, '收藏')
  if (!state) throw new Error('收藏服务返回异常，请稍后重试。')
  return readState(state)
}

// 社区评分为公开数据，游客和登录用户看到同一组统计。
export async function getRatingSummary(kind: CatalogKind, targetId: number, signal: AbortSignal) {
  const summary = await requestWeb<{ average?: unknown; count?: unknown; distribution?: unknown }>(
    `catalog/rating-summary?${targetQuery(kind, targetId)}`,
    { signal, cache: 'no-store', headers: { Accept: 'application/json' } },
    '社区评分',
  )
  const average = summary?.average ?? null
  const count = summary?.count ?? 0
  const distribution = summary?.distribution
  const valid = (average === null || (typeof average === 'number' && Number.isFinite(average))) &&
    Number.isInteger(count) && (count as number) >= 0 &&
    Array.isArray(distribution) && distribution.length === 10 &&
    distribution.every((value) => Number.isInteger(value) && value >= 0)
  if (!valid) throw new Error('社区评分服务返回异常，请稍后重试。')
  return {
    average: average as number | null,
    count: count as number,
    distribution: [...distribution] as number[],
  }
}
