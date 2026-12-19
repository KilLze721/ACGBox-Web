import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { CatalogKind } from '@/api/catalog'

export type CatalogSort = 'new' | 'old' | 'name' | 'relevance'
export type CollectionFilter = 'ALL' | 'COLLECTED' | 'UNCOLLECTED'

export interface CatalogQuery {
  keyword: string
  typeId?: number
  adaptationTypeId?: number
  regionId?: number
  status?: number
  year: string
  tagIds: number[]
  sort: CatalogSort
  collectionFilter: CollectionFilter
  pageNum: number
}

// 公开目录统一每页 20 条，旧链接中的每页条数不参与查询。
const defaultPageSize = 20
const sortFields = {
  relevance: { sortBy: 'RELEVANCE', sortDirection: 'DESC' },
  new: { sortBy: 'DATE', sortDirection: 'DESC' },
  old: { sortBy: 'DATE', sortDirection: 'ASC' },
  name: { sortBy: 'NAME', sortDirection: 'ASC' },
} as const

function typeKey(kind: CatalogKind) {
  return kind === 'anime' ? 'broadcastTypeId' : 'bookTypeId'
}

function first(value: LocationQuery[string] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

function integer(value: string, min = 1) {
  const number = Number(value)
  return /^\d+$/.test(value) && Number.isSafeInteger(number) && number >= min &&
    number <= 2_147_483_647 ? number : undefined
}

// URL 是已应用条件的来源，保留可分享的筛选组合并去重重复标签。
export function readCatalogQuery(kind: CatalogKind, query: LocationQuery): CatalogQuery {
  const year = first(query.year)
  const collection = first(query.collectionFilter)
  const keyword = first(query.keyword).trim()
  return {
    keyword,
    typeId: integer(first(query[typeKey(kind)])),
    adaptationTypeId: integer(first(query.adaptationTypeId)),
    regionId: integer(first(query.regionId)),
    status: integer(first(query.status), 0),
    year: year === 'UNKNOWN' || (/^\d{4}$/.test(year) && Number(year) > 0) ? year : '',
    tagIds: [...new Set([query.tagIds].flat().flatMap((value) => {
      const id = integer(value ?? '')
      return id === undefined ? [] : [id]
    }))],
    sort: query.sortBy === 'NAME' ? 'name'
      : keyword && (!query.sortBy || query.sortBy === 'RELEVANCE') ? 'relevance'
      : query.sortDirection === 'ASC' ? 'old' : 'new',
    collectionFilter: collection === 'COLLECTED' || collection === 'UNCOLLECTED' ? collection : 'ALL',
    pageNum: integer(first(query.pageNum)) ?? 1,
  }
}

export function catalogRouteQuery(kind: CatalogKind, query: CatalogQuery): LocationQueryRaw {
  return {
    keyword: query.keyword || undefined,
    [typeKey(kind)]: query.typeId,
    adaptationTypeId: query.adaptationTypeId,
    regionId: query.regionId,
    status: query.status,
    year: query.year || undefined,
    tagIds: query.tagIds.length ? query.tagIds : undefined,
    collectionFilter: query.collectionFilter === 'ALL' ? undefined : query.collectionFilter,
    // 带关键词时必须写明日期排序，否则刷新后会回到搜索相关性。
    ...(query.sort === 'new' && !query.keyword ? {} : sortFields[query.sort]),
    pageNum: query.pageNum === 1 ? undefined : query.pageNum,
  }
}

export function catalogRequestQuery(kind: CatalogKind, query: CatalogQuery) {
  const result = new URLSearchParams({
    ...sortFields[query.sort],
    pageNum: String(query.pageNum),
    pageSize: String(defaultPageSize),
  })
  for (const [key, raw] of Object.entries(catalogRouteQuery(kind, query))) {
    if (raw === undefined || raw === null) continue
    if (Array.isArray(raw)) {
      for (const value of raw) if (value != null) result.append(key, String(value))
    } else result.set(key, String(raw))
  }
  return result
}
