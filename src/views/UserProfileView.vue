<script setup lang="ts">
/**
 * 用户个人主页：本人读取私密资料与收藏，游客和他人只读取公开白名单数据。
 * 筛选与页码保存在 URL，切换用户、退出登录或换号时中止旧请求并清空旧数据。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { AccountUnavailableError, getOwnCollections, getPublicCollections, getPublicUserProfile } from '@/api/collections'
import type { CollectionList, CollectionPageData, CollectionQuery, CollectionRow, PublicTargetType, PublicUserProfile } from '@/api/collections'
import { collectionStatuses } from '@/api/collection'
import type { CollectionStatus } from '@/api/collection'
import { WebAuthError } from '@/api/session'
import CatalogCover from '@/components/CatalogCover.vue'
import CatalogIcon from '@/components/CatalogIcon.vue'
import PublicAvatar from '@/components/PublicAvatar.vue'
import { usePublicProfile } from '@/stores/profile'
import { usePublicSession } from '@/stores/session'
import '@/assets/profile.css'

// 动画用想看/在看/看过，书籍用想读/在读/读过；混合类型时用中性文案。
const statusLabels = {
  ANIME: { WANT: '想看', DOING: '在看', DONE: '看过', ON_HOLD: '搁置', DROPPED: '抛弃' },
  BOOK: { WANT: '想读', DOING: '在读', DONE: '读过', ON_HOLD: '搁置', DROPPED: '抛弃' },
  MIXED: { WANT: '计划中', DOING: '进行中', DONE: '已完成', ON_HOLD: '搁置', DROPPED: '抛弃' },
} as const
const typeOptions = [
  { value: '', label: '全部' },
  { value: 'ANIME', label: '动画' },
  { value: 'BOOK', label: '书籍' },
] as const

const route = useRoute()
const router = useRouter()
const session = usePublicSession()
const account = usePublicProfile()

const userId = computed(() => String(route.params.userId ?? ''))
// 账号 ID 是 Java long 的正十进制表示：校验和请求都按字符串处理，避免超过安全整数后失真。
const longMax = '9223372036854775807'
function accountIdDigits(value: string) {
  return /^\d+$/.test(value) ? value.replace(/^0+/, '') : ''
}
function isValidAccountId(value: string) {
  const digits = accountIdDigits(value)
  if (!digits) return false
  if (digits.length !== longMax.length) return digits.length < longMax.length
  return digits <= longMax
}
const validUserId = computed(() => isValidAccountId(userId.value))
// 只有当前会话本身就是这个账号时才展示私密数据，其余情况一律按公开视角读取。
const isSelf = computed(() => session.signedIn &&
  accountIdDigits(String(session.user?.id ?? '')) === accountIdDigits(userId.value))

function readQuery(): CollectionQuery {
  const raw = route.query
  const targetType = raw.targetType === 'ANIME' || raw.targetType === 'BOOK' ? raw.targetType : undefined
  const status = typeof raw.status === 'string'
    ? collectionStatuses.find((value) => value === raw.status)
    : undefined
  const pageText = typeof raw.page === 'string' ? raw.page : ''
  const page = /^\d+$/.test(pageText) && Number(pageText) >= 1 && Number(pageText) <= 100_000 ? Number(pageText) : 1
  return { page, targetType, status }
}

const query = computed(readQuery)
const hasFilter = computed(() => Boolean(query.value.targetType || query.value.status))
const statusOptions = computed(() => {
  const labels = query.value.targetType === 'ANIME'
    ? statusLabels.ANIME
    : query.value.targetType === 'BOOK' ? statusLabels.BOOK : statusLabels.MIXED
  return [{ value: '', label: '全部' }, ...collectionStatuses.map((value) => ({ value, label: labels[value] }))]
})

const publicProfile = ref<PublicUserProfile | null>(null)
const profileLoading = ref(false)
const profileError = ref('')
const profileRetry = ref(0)
const missing = ref(false)
const list = ref<CollectionList | null>(null)
const listLoading = ref(false)
const listError = ref('')
const listRetry = ref(0)
let profileRequest: AbortController | undefined
let listRequest: AbortController | undefined
let loadedKey = ''

// 本人资料复用全局资料仓库，与页头头像保持一致。
const selfProfile = computed<PublicUserProfile | null>(() => {
  const current = account.profile
  return current ? {
    username: current.username,
    nickname: current.nickname,
    avatarUrl: current.avatarUrl,
    bio: current.bio,
  } : null
})
const shownProfile = computed(() => isSelf.value ? selfProfile.value : publicProfile.value)
const displayName = computed(() =>
  shownProfile.value?.nickname?.trim() || shownProfile.value?.username || (isSelf.value ? session.user?.username : '') || '')
const bio = computed(() => shownProfile.value?.bio?.trim() || '')
const profileFailure = computed(() => isSelf.value ? account.loadError : profileError.value)

const pageData = computed(() => list.value?.visible === true ? list.value : null)
const privateList = computed(() => list.value?.visible === false)
const rows = computed(() => pageData.value?.rows ?? [])
const total = computed(() => pageData.value?.total ?? 0)
// 私密界面不展示计数，空收藏也不显示。
const showCount = computed(() => Boolean(pageData.value && total.value > 0))
const unit = computed(() => query.value.targetType === 'ANIME' ? '部' : query.value.targetType === 'BOOK' ? '本' : '项')
// 重新读取期间保留筛选项与上一次的统计，避免筛选面板随加载态闪烁。
const lastPage = ref<CollectionPageData | null>(null)
const filterPage = computed(() => pageData.value ?? lastPage.value)
const showFilters = computed(() => Boolean(filterPage.value && (filterPage.value.total > 0 || hasFilter.value)))
const emptyMessage = computed(() => {
  if (!pageData.value) return ''
  if (hasFilter.value) return '没有符合当前筛选的作品。'
  return isSelf.value ? '还没有收藏任何作品。' : '暂无收藏。'
})
const pageNumbers = computed(() => {
  const last = pageData.value?.totalPages ?? 0
  const current = pageData.value?.page ?? 1
  const pages = [...new Set([1, current - 1, current, current + 1, last])]
    .filter((number) => number >= 1 && number <= last)
  return pages.flatMap((number, index) =>
    (pages[index - 1] ?? number) < number - 1 ? [`gap-${number}`, number] : [number],
  )
})

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback
}

// 令牌失效即回到游客，页面随后按公开视角重新读取。
function expire(error: unknown) {
  if (!(error instanceof WebAuthError) || error.code !== 401) return false
  session.signOut()
  return true
}

async function loadPublicProfile() {
  profileRequest?.abort()
  publicProfile.value = null
  profileLoading.value = false
  profileError.value = ''
  if (!validUserId.value || isSelf.value) return
  const request = new AbortController()
  profileRequest = request
  profileLoading.value = true
  try {
    const result = await getPublicUserProfile(userId.value, request.signal)
    if (request.signal.aborted) return
    if (!result) missing.value = true
    else publicProfile.value = result
  } catch (error) {
    if (request.signal.aborted) return
    // 账号不存在或已禁用统一交给整页提示，不再分别显示资料与收藏错误。
    if (error instanceof AccountUnavailableError) {
      missing.value = true
      publicProfile.value = null
      return
    }
    profileError.value = messageOf(error, '用户资料读取失败，请稍后重试。')
  } finally {
    if (profileRequest === request) profileLoading.value = false
  }
}

async function loadList() {
  listRequest?.abort()
  // 换用户或换会话时不再沿用上一位的筛选项统计。
  const key = `${userId.value}|${session.session?.token ?? ''}`
  if (key !== loadedKey) {
    loadedKey = key
    lastPage.value = null
  }
  list.value = null
  listLoading.value = false
  listError.value = ''
  if (!validUserId.value) return
  const request = new AbortController()
  listRequest = request
  listLoading.value = true
  const params = query.value
  const self = isSelf.value
  const token = session.session?.token
  try {
    const result = self && token
      ? await getOwnCollections(token, params, request.signal)
      : await getPublicCollections(userId.value, params, request.signal)
    if (request.signal.aborted) return
    // 公开接口对未知用户返回 404，与资料读取共用“用户不存在”状态。
    if (result === null) {
      missing.value = true
      return
    }
    list.value = result
    lastPage.value = result.visible ? result : null
    // 页码超出范围时回到最后一页，避免停在空页。
    if (result.visible && result.totalPages > 0 && params.page > result.totalPages) {
      await router.replace({
        name: 'user-profile',
        params: { userId: userId.value },
        query: routeQuery({ ...params, page: result.totalPages }),
      })
    }
  } catch (error) {
    if (request.signal.aborted) return
    // 资料与收藏并发请求都可能先返回账号不可用，统一清空本账号列表后走整页提示。
    if (error instanceof AccountUnavailableError) {
      missing.value = true
      list.value = null
      lastPage.value = null
      return
    }
    if (!expire(error)) listError.value = messageOf(error, '收藏列表读取失败，请稍后重试。')
  } finally {
    if (listRequest === request) listLoading.value = false
  }
}

// 换用户、退出或换号、筛选与页码变化都重新读取，并在离开时中止旧请求。
watch([userId, isSelf, () => session.session?.token, profileRetry], () => {
  missing.value = false
  if (isSelf.value && !account.profile && !account.loading) void account.refresh()
  void loadPublicProfile()
}, { immediate: true })
watch([userId, isSelf, () => session.session?.token, () => query.value, listRetry], () => { void loadList() }, { immediate: true })

onBeforeUnmount(() => {
  profileRequest?.abort()
  listRequest?.abort()
})

// 页头文档标题跟随当前主页的展示名，切换筛选时保持。
watch([displayName, () => route.fullPath], ([name]) => {
  document.title = name ? `${name} · ACGBox` : '个人主页 · ACGBox'
}, { immediate: true })

function routeQuery(next: CollectionQuery) {
  return {
    ...(next.targetType ? { targetType: next.targetType } : {}),
    ...(next.status ? { status: next.status } : {}),
    ...(next.page > 1 ? { page: String(next.page) } : {}),
  }
}

function navigate(patch: Partial<CollectionQuery>) {
  return router.push({
    name: 'user-profile',
    params: { userId: userId.value },
    query: routeQuery({ ...query.value, ...patch }),
  })
}

function chooseType(value: string) {
  void navigate({ targetType: value === 'ANIME' || value === 'BOOK' ? value : undefined, page: 1 })
}

function chooseStatus(value: string) {
  const status = collectionStatuses.find((item) => item === value)
  void navigate({ status, page: 1 })
}

function clearFilters() {
  void router.push({ name: 'user-profile', params: { userId: userId.value } })
}

function goToPage(page: number) {
  if (page === query.value.page || page < 1) return
  void navigate({ page })
}

function detailLink(row: CollectionRow) {
  return {
    name: 'work-detail',
    params: { kind: row.targetType === 'ANIME' ? 'anime' : 'book', id: row.targetId },
  }
}

function rowKind(row: CollectionRow) {
  return row.targetType === 'ANIME' ? '动画' : '书籍'
}

function rowStatus(row: CollectionRow) {
  return statusLabels[row.targetType === 'ANIME' ? 'ANIME' : 'BOOK'][row.status]
}

function rowRating(row: CollectionRow) {
  return row.rating === null ? '未评分' : `${row.rating} 分`
}

function retryProfile() {
  profileRetry.value += 1
  if (isSelf.value) void account.refresh()
}

function retryList() {
  listRetry.value += 1
}

// 标签页和链接共用当前筛选文案，选择状态时按类型显示。
function isTypeActive(value: string) {
  return (value === 'ANIME' || value === 'BOOK' ? value : undefined) === query.value.targetType
}

function isStatusActive(value: string) {
  return (collectionStatuses.find((item) => item === value) ?? undefined) === query.value.status
}
</script>

<template>
  <section class="profile-page user-page">
    <div v-if="missing || !validUserId" class="profile-panel profile-state user-state">
      <h1>用户不存在或已被禁用</h1>
      <p class="profile-muted">该账号可能已被删除、禁用，或链接有误。</p>
      <RouterLink class="profile-button" :to="{ name: 'anime' }">返回动画目录</RouterLink>
    </div>

    <template v-else>
      <section class="identity" aria-labelledby="profile-name">
        <div class="identity-avatar">
          <PublicAvatar :url="shownProfile?.avatarUrl" />
        </div>
        <div class="identity-copy">
          <h1 id="profile-name">{{ displayName || '…' }}</h1>
          <p v-if="bio" class="identity-bio">{{ bio }}</p>
        </div>
        <RouterLink v-if="isSelf" class="profile-button identity-edit" :to="{ name: 'edit-profile' }">
          <CatalogIcon name="pen" />编辑资料
        </RouterLink>
      </section>

      <p v-if="profileFailure && !shownProfile" class="identity-error" role="alert">
        <span class="profile-error">{{ profileFailure }}</span>
        <button class="profile-button" type="button" @click="retryProfile">重试</button>
      </p>

      <section class="shelf" aria-labelledby="shelf-title">
        <header class="shelf-head">
          <h2 id="shelf-title" tabindex="-1">{{ isSelf ? '我的收藏' : '收藏' }}</h2>
          <output v-if="showCount" class="shelf-count">{{ total }} {{ unit }}</output>
        </header>

        <div v-if="showFilters" class="shelf-controls">
          <div class="shelf-facet">
            <span id="shelf-type-label" class="shelf-facet-name">类型</span>
            <div class="shelf-options" role="group" aria-labelledby="shelf-type-label">
              <button
                v-for="option in typeOptions"
                :key="option.value"
                class="catalog-option"
                type="button"
                :aria-pressed="isTypeActive(option.value)"
                @click="chooseType(option.value)"
              >{{ option.label }}</button>
            </div>
          </div>
          <div class="shelf-facet">
            <span id="shelf-status-label" class="shelf-facet-name">状态</span>
            <div class="shelf-options" role="group" aria-labelledby="shelf-status-label">
              <button
                v-for="option in statusOptions"
                :key="option.value"
                class="catalog-option"
                type="button"
                :aria-pressed="isStatusActive(option.value)"
                @click="chooseStatus(option.value)"
              >{{ option.label }}</button>
            </div>
          </div>
        </div>

        <p v-if="listLoading" class="shelf-quiet" role="status">正在读取收藏…</p>

        <div v-else-if="listError" class="shelf-quiet">
          <p class="profile-error" role="alert">{{ listError }}</p>
          <button class="profile-button" type="button" @click="retryList">重试</button>
        </div>

        <p v-else-if="privateList" class="shelf-quiet">该用户未公开收藏。</p>

        <template v-else-if="pageData">
          <ul v-if="rows.length" class="shelf-list" aria-label="收藏作品">
            <li v-for="row in rows" :key="`${row.targetType}-${row.targetId}`" class="shelf-row">
              <RouterLink v-if="row.available" class="shelf-work" :to="detailLink(row)">
                <span class="shelf-cover" :class="{ 'shelf-cover-empty': !row.coverUrl }">
                  <CatalogCover v-if="row.coverUrl" :src="row.coverUrl" :alt="`${row.name ?? ''}封面`" />
                </span>
                <span class="shelf-copy">
                  <span class="shelf-name">{{ row.name }}</span>
                  <span class="shelf-meta">
                    <span>{{ rowKind(row) }}</span>
                    <span>{{ rowStatus(row) }}</span>
                    <span :class="{ 'shelf-unrated': row.rating === null }">{{ rowRating(row) }}</span>
                  </span>
                </span>
                <CatalogIcon name="right" />
              </RouterLink>
              <div v-else class="shelf-work is-unavailable">
                <span class="shelf-cover shelf-cover-empty" aria-hidden="true"></span>
                <span class="shelf-copy">
                  <span class="shelf-name">作品暂不可查看</span>
                  <span class="shelf-meta"><span>{{ rowKind(row) }}</span><span>{{ rowStatus(row) }}</span></span>
                </span>
              </div>
            </li>
          </ul>

          <div v-else class="shelf-quiet">
            <p>{{ emptyMessage }}</p>
            <button v-if="hasFilter" class="profile-button" type="button" @click="clearFilters">清除筛选</button>
          </div>

          <nav v-if="pageData.totalPages > 1" class="shelf-pager" aria-label="收藏分页">
            <button
              class="catalog-quiet catalog-page-button"
              type="button"
              aria-label="上一页"
              :disabled="pageData.page <= 1"
              @click="goToPage(pageData.page - 1)"
            ><CatalogIcon name="left" /></button>
            <template v-for="number in pageNumbers" :key="number">
              <button
                v-if="typeof number === 'number'"
                class="catalog-quiet catalog-page-button"
                type="button"
                :aria-label="`第 ${number} 页`"
                :aria-current="number === pageData.page ? 'page' : undefined"
                @click="goToPage(number)"
              >{{ number }}</button>
              <span v-else aria-hidden="true">…</span>
            </template>
            <button
              class="catalog-quiet catalog-page-button"
              type="button"
              aria-label="下一页"
              :disabled="pageData.page >= pageData.totalPages"
              @click="goToPage(pageData.page + 1)"
            ><CatalogIcon name="right" /></button>
          </nav>
        </template>
      </section>
    </template>
  </section>
</template>
