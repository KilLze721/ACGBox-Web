import { collectionStatuses } from '@/api/collection'
import type { CollectionStatus } from '@/api/collection'

export type CatalogKind = 'anime' | 'book'

export interface CatalogOption {
  id: number
  name: string
}

export interface CatalogFilters {
  broadcastTypes?: CatalogOption[]
  bookTypes?: CatalogOption[]
  adaptationTypes: CatalogOption[]
  regions?: CatalogOption[]
  statuses: CatalogOption[]
  years: number[]
  hasUnknownYear: boolean
  tags: CatalogOption[]
}

export interface CatalogWork {
  id: number
  name: string
  aliasNames: string[]
  coverImageUrl: string | null
  status: number
  adaptationType: CatalogOption | null
  region?: CatalogOption | null
  tags: CatalogOption[]
  persons: { personName: string; role?: string | null }[]
  companies: { companyName: string; role?: string | null }[]
  airDate?: string | null
  broadcastType?: CatalogOption | null
  publishDate?: string | null
  bookType?: CatalogOption | null
}

// 目录条目额外返回社区评分与当前账号的个人状态，游客的个人状态为 null。
export interface CatalogWorkRow extends CatalogWork {
  average: number | null
  ratingCount: number
  myStatus: CollectionStatus | null
  myRating: number | null
}

export interface CatalogPage {
  pageNum: number
  pageSize: number
  pages: number
  total: number
  rows: CatalogWorkRow[]
}

// 详情沿用目录字段，同系列摘要保留作品类别以便跨目录跳转。
export interface CatalogWorkDetail extends CatalogWork {
  description: string | null
  series: CatalogOption | null
  episodeCount?: number | null
  volumeCount?: number | null
  chapterCount?: number | null
  externalLinks: { title: string; url: string; sortOrder: number | null }[]
  relatedWorks: (Pick<CatalogWork, 'id' | 'name' | 'coverImageUrl' | 'airDate' | 'publishDate' |
    'broadcastType' | 'bookType'> & { targetType: 'ANIME' | 'BOOK' })[]
}

// 公开接口使用同源代理；个人筛选和登录后的目录请求携带公开站令牌。
interface CatalogRequestOptions {
  allowMissing?: boolean
  token?: string | null
}

async function getCatalog<T>(path: string, signal: AbortSignal, options: CatalogRequestOptions = {}): Promise<T | null> {
  let response: Response
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  try {
    // 每次读取实时请求，连接失败时不显示先前缓存的作品。
    response = await fetch(`/api/web/${path}`, { signal, cache: 'no-store', headers })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('无法连接资料服务，请检查网络后重试。')
  }
  const missing = Boolean(options.allowMissing) && response.status === 404
  if (!response.ok && !missing) throw new Error('资料服务暂时不可用，请稍后重试。')
  const result: { code: number; message?: string; data?: T } | null = await response.json().catch(() => null)
  // 代理有时会返回 HTML 错误页，只有后端的 404 业务响应才表示作品不存在。
  if (missing && result?.code === 404) return null
  // 搜索候选过多等业务反馈直接展示给用户，便于调整关键词。
  if (result && result.code !== 200 && typeof result.message === 'string' && result.message.trim())
    throw new Error(result.message)
  if (!response.ok || result?.code !== 200 || result.data == null) throw invalidCatalogData()
  return result.data
}

function invalidCatalogData() {
  return new Error('资料服务返回异常，请检查后端连接后重试。')
}

// 必须取得可渲染的作品及分页数据，缺字段时不能当成空目录或渲染残缺作品。
function hasWorkFields(work: CatalogWork | null) {
  return work && Number.isSafeInteger(work.id) && work.id > 0 && typeof work.name === 'string' &&
    Array.isArray(work.aliasNames) && Array.isArray(work.tags) &&
    Array.isArray(work.persons) && Array.isArray(work.companies)
}

// 目录条目还必须带有社区评分与本人状态字段，游客的个人状态为 null。
function hasRowFields(work: CatalogWorkRow) {
  const average = work.average
  const rating = work.myRating
  const status = work.myStatus
  const validAverage = average === null || (typeof average === 'number' && Number.isFinite(average))
  const validStatus = status === null ||
    (typeof status === 'string' && (collectionStatuses as readonly string[]).includes(status))
  const validRating = rating === null ||
    (Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 10)
  return validAverage && validStatus && validRating &&
    Number.isInteger(work.ratingCount) && work.ratingCount >= 0
}

export async function getCatalogPage(
  kind: CatalogKind,
  query: URLSearchParams,
  signal: AbortSignal,
  token: string | null = null,
) {
  const page = await getCatalog<CatalogPage>(`${kind}/page?${query}`, signal, { token })
  if (!page || !Array.isArray(page.rows) || !page.rows.every((work) => hasWorkFields(work) && hasRowFields(work)) ||
    !Number.isSafeInteger(page.total) || page.total < 0 ||
    !Number.isSafeInteger(page.pages) || page.pages < 0 ||
    !Number.isSafeInteger(page.pageNum) || page.pageNum < 1) throw invalidCatalogData()
  return page
}

export async function getCatalogFilters(kind: CatalogKind, signal: AbortSignal) {
  const filters = await getCatalog<CatalogFilters>(`${kind}/filters`, signal)
  if (!filters || !Array.isArray(filters.adaptationTypes) || !Array.isArray(filters.statuses) ||
    !Array.isArray(filters.years) || !Array.isArray(filters.tags)) throw invalidCatalogData()
  return filters
}

export async function getCatalogDetail(kind: CatalogKind, id: string, signal: AbortSignal) {
  const work = await getCatalog<CatalogWorkDetail>(`${kind}/detail/${id}`, signal, { allowMissing: true })
  if (work !== null && (!hasWorkFields(work) || !Array.isArray(work.externalLinks) ||
    !Array.isArray(work.relatedWorks))) throw invalidCatalogData()
  return work
}
