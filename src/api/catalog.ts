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

export interface CatalogPage {
  pageNum: number
  pageSize: number
  pages: number
  total: number
  rows: CatalogWork[]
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

// 公开接口使用同源代理，不读取管理端登录状态或发送管理令牌。
async function getCatalog<T>(path: string, signal: AbortSignal): Promise<T>
async function getCatalog<T>(path: string, signal: AbortSignal, allowMissing: true): Promise<T | null>
async function getCatalog<T>(path: string, signal: AbortSignal, allowMissing = false): Promise<T | null> {
  const response = await fetch(`/api/web/${path}`, { signal, headers: { Accept: 'application/json' } })
  if (allowMissing && response.status === 404) return null
  if (!response.ok) throw new Error('资料读取失败，请稍后重试。')
  const result: { code: number; message?: string; data?: T } = await response.json()
  if (result.code !== 200 || result.data == null)
    throw new Error(result.message || '资料读取失败，请稍后重试。')
  return result.data
}

export function getCatalogPage(kind: CatalogKind, query: URLSearchParams, signal: AbortSignal) {
  return getCatalog<CatalogPage>(`${kind}/page?${query}`, signal)
}

export function getCatalogFilters(kind: CatalogKind, signal: AbortSignal) {
  return getCatalog<CatalogFilters>(`${kind}/filters`, signal)
}

export function getCatalogDetail(kind: CatalogKind, id: string, signal: AbortSignal) {
  return getCatalog<CatalogWorkDetail>(`${kind}/detail/${id}`, signal, true)
}
