<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getCatalogFilters, getCatalogPage } from '@/api/catalog'
import type { CatalogFilters as Filters, CatalogKind, CatalogPage, CatalogWorkRow as CatalogRow } from '@/api/catalog'
import { catalogRequestQuery, catalogRouteQuery, readCatalogQuery } from '@/catalogQuery'
import type { CatalogQuery, CatalogSort, CollectionFilter } from '@/catalogQuery'
import type { CollectionState } from '@/api/collection'
import { WebAuthError } from '@/api/session'
import type { LoginOutcome } from '@/api/session'
import CatalogCollectDialog from '@/components/CatalogCollectDialog.vue'
import CatalogFilters from '@/components/CatalogFilters.vue'
import CatalogWorkRow from '@/components/CatalogWorkRow.vue'
import CatalogIcon from '@/components/CatalogIcon.vue'
import { usePublicSession } from '@/stores/session'
import '@/assets/catalog.css'

const props = defineProps<{ kind: CatalogKind; loginOutcome?: LoginOutcome | null }>()
const emit = defineEmits<{ 'request-login': [] }>()
const route = useRoute()
const router = useRouter()
const session = usePublicSession()
const query = computed(() => readCatalogQuery(props.kind, route.query))
const keyword = ref(query.value.keyword)
const resultsTitle = ref<HTMLElement>()
const page = ref<CatalogPage>()
const pageJump = ref(String(query.value.pageNum))
const pageJumpError = ref('')
const changingPage = ref(false)
const filters = ref<Filters>()
const listLoading = ref(true)
const listError = ref('')
const filtersLoading = ref(true)
const filtersError = ref(false)
const retryList = ref(0)
const retryFilters = ref(0)
// 游客被要求先登录时暂存原动作，登录成功后继续应用筛选或打开收藏弹窗。
const pendingAction = ref<
  { type: 'filter'; value: Exclude<CollectionFilter, 'ALL'> } | { type: 'edit'; workId: number } | null
>(null)
const dialogWork = ref<CatalogRow | null>(null)
// 个人筛选需要公开站登录，游客直达带个人条件的地址时只展示登录提示。
const authRequired = computed(() => query.value.collectionFilter !== 'ALL' && !session.signedIn)
const sortOptions = computed<{ value: CatalogSort; label: string; title: string }[]>(() => [
  ...(query.value.keyword ? [{ value: 'relevance' as const, label: '相关性', title: '按关键词相关性排序' }] : []),
  { value: 'new', label: '最新', title: '日期从新到旧' },
  { value: 'old', label: '最早', title: '日期从旧到新' },
  { value: 'name', label: '名称', title: '按作品名称排序' },
])
const typeLabel = computed(() => props.kind === 'anime' ? '放送类型' : '书籍类型')
const statusLabel = computed(() => props.kind === 'anime' ? '放送状态' : '连载状态')
const workType = computed(() => props.kind === 'anime' ? filters.value?.broadcastTypes : filters.value?.bookTypes)
const applied = computed(() => {
  const { keyword, typeId, adaptationTypeId, status, regionId, year, tagIds, collectionFilter } = query.value
  const chips: { key: string; label: string; clear: Partial<CatalogQuery> }[] = []
  if (collectionFilter !== 'ALL')
    chips.push({
      key: 'collection',
      label: collectionFilter === 'COLLECTED' ? '已收藏' : '未收藏',
      clear: { collectionFilter: 'ALL' },
    })
  if (keyword) chips.push({ key: 'keyword', label: keyword, clear: { keyword: '' } })
  if (typeId !== undefined)
    chips.push({ key: 'type', label: workType.value?.find(({ id }) => id === typeId)?.name ?? typeLabel.value, clear: { typeId: undefined } })
  if (adaptationTypeId !== undefined)
    chips.push({ key: 'adaptation', label: filters.value?.adaptationTypes.find(({ id }) => id === adaptationTypeId)?.name ?? '改编类型', clear: { adaptationTypeId: undefined } })
  if (status !== undefined)
    chips.push({ key: 'status', label: filters.value?.statuses.find(({ id }) => id === status)?.name ?? statusLabel.value, clear: { status: undefined } })
  if (regionId !== undefined)
    chips.push({ key: 'region', label: filters.value?.regions?.find(({ id }) => id === regionId)?.name ?? '已选地区', clear: { regionId: undefined } })
  if (year) chips.push({ key: 'year', label: year === 'UNKNOWN' ? '年份未知' : `${year} 年`, clear: { year: '' } })
  for (const id of tagIds)
    chips.push({ key: `tag-${id}`, label: filters.value?.tags.find((tag) => tag.id === id)?.name ?? '已选标签', clear: { tagIds: tagIds.filter((tag) => tag !== id) } })
  return chips
})
const pageNumbers = computed(() => {
  const last = page.value?.pages ?? 0
  const current = page.value?.pageNum ?? 1
  const nearby = [1, current - 1, current, current + 1, last]
  const pages = [...new Set(nearby)].filter((number) => number >= 1 && number <= last)
  return pages.flatMap((number, index) =>
    (pages[index - 1] ?? number) < number - 1 ? [`gap-${number}`, number] : [number],
  )
})
// 个人筛选没有结果时给出对应说明，混合其他条件时沿用通用文案。
const emptyTitle = computed(() => {
  const others = applied.value.some((chip) => chip.key !== 'collection')
  if (!others && query.value.collectionFilter === 'COLLECTED') return '还没有收藏任何作品'
  if (!others && query.value.collectionFilter === 'UNCOLLECTED') return '所有公开作品都已收藏'
  return applied.value.length ? '没有找到符合条件的作品' : '暂无公开作品'
})

watch([() => props.kind, () => query.value.keyword], () => { keyword.value = query.value.keyword })

// 翻页、刷新或恢复历史条件后，让输入框显示当前页。
watch([() => route.fullPath, () => page.value?.pageNum], () => {
  pageJump.value = String(page.value?.pageNum ?? query.value.pageNum)
  pageJumpError.value = ''
})

// 目录列表与筛选项独立读取；登录状态变化、筛选变化或刷新当前页都重新读取。
let listController: AbortController | undefined

async function loadList(mode: 'route' | 'refresh' = 'route') {
  listController?.abort()
  listError.value = ''
  if (authRequired.value) {
    page.value = undefined
    listLoading.value = false
    return
  }
  const controller = new AbortController()
  listController = controller
  if (mode === 'route') {
    listLoading.value = true
    page.value = undefined
  }
  const current = query.value
  const token = session.session?.token ?? null
  try {
    const result = await getCatalogPage(props.kind, catalogRequestQuery(props.kind, current), controller.signal, token)
    if (controller.signal.aborted) return
    if (current.pageNum > Math.max(1, result.pages)) {
      await router.replace({
        name: props.kind,
        query: catalogRouteQuery(props.kind, { ...current, pageNum: Math.max(1, result.pages) }),
      })
    } else page.value = result
  } catch (error) {
    if (controller.signal.aborted) return
    // 个人筛选使用过期令牌时回到游客态，个人条件由登录提示接手。
    if (error instanceof WebAuthError && error.code === 401) {
      session.signOut()
      return
    }
    listError.value = error instanceof Error ? error.message : '请稍后重试。'
  } finally {
    if (listController === controller) listLoading.value = false
  }
}

// 切换目录、前进后退、登录状态变化和重试都重新读取当前条件。
watch(
  [() => props.kind, () => route.fullPath, () => session.session?.token, retryList],
  () => { void loadList() },
  { immediate: true },
)

watch([() => props.kind, retryFilters], async ([kind], _, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  filtersLoading.value = true
  filtersError.value = false
  filters.value = undefined
  try {
    const result = await getCatalogFilters(kind, controller.signal)
    if (!controller.signal.aborted) filters.value = result
  } catch {
    if (!controller.signal.aborted) filtersError.value = true
  } finally {
    if (!controller.signal.aborted) filtersLoading.value = false
  }
}, { immediate: true })

function changeQuery(patch: Partial<CatalogQuery>) {
  // 新搜索按相关性开始，移除关键词时恢复日期排序，其余条件沿用网址。
  if (patch.keyword !== undefined && patch.keyword !== query.value.keyword) {
    patch = { ...patch, sort: patch.keyword ? 'relevance' : 'new' }
  }
  // 个人筛选先登录，登录成功后由待处理动作继续应用同一条件。
  const collectionFilter = patch.collectionFilter
  if (collectionFilter && collectionFilter !== 'ALL' && !session.signedIn) {
    pendingAction.value = { type: 'filter', value: collectionFilter }
    emit('request-login')
    return Promise.resolve()
  }
  return router.push({
    name: props.kind,
    query: catalogRouteQuery(props.kind, { ...query.value, pageNum: 1, ...patch }),
  })
}

// 行内收藏入口先确认登录，登录后继续打开同一部作品的收藏弹窗。
function openCollectDialog(work: CatalogRow) {
  if (!session.signedIn) {
    pendingAction.value = { type: 'edit', workId: work.id }
    emit('request-login')
    return
  }
  dialogWork.value = work
}

function closeCollectDialog() {
  dialogWork.value = null
}

// 保存成功先更新行内状态，再静默刷新当前页以同步社区评分、补位与总页数，滚动位置不变。
async function handleSaved(state: CollectionState) {
  const work = dialogWork.value
  dialogWork.value = null
  if (work) {
    work.myStatus = state.status
    work.myRating = state.rating
  }
  await loadList('refresh')
}

// 登录成功后继续游客之前点击的筛选或收藏编辑；页面数据到达后仍按作品 ID 找回目标行。
watch([() => session.session?.token, () => page.value], () => {
  const pending = pendingAction.value
  if (!pending || !session.signedIn) return
  if (pending.type === 'filter') {
    pendingAction.value = null
    void changeQuery({ collectionFilter: pending.value })
    return
  }
  const work = page.value?.rows.find((row) => row.id === pending.workId)
  if (!work) return
  pendingAction.value = null
  dialogWork.value = work
})

// 登录弹窗被取消或关闭且未登录成功时，丢弃本次待续接动作，避免之后从页头登录时重放。
watch(() => props.loginOutcome, (outcome) => {
  if (outcome?.status === 'cancelled') pendingAction.value = null
})

// 切换目录时丢弃待处理动作并关闭弹窗；换号或退出后不再保留上一账号的弹窗。
watch(() => props.kind, () => {
  pendingAction.value = null
  dialogWork.value = null
})
watch(() => session.session?.token, (token, previous) => {
  if (!token) {
    pendingAction.value = null
    dialogWork.value = null
    return
  }
  if (previous) dialogWork.value = null
})

function clearQuery() {
  keyword.value = ''
  return changeQuery(readCatalogQuery(props.kind, {}))
}

// 后端恢复后可从结果区一次重试列表和此前失败的筛选项，沿用当前查询。
function retryCatalog() {
  retryList.value++
  if (filtersError.value) retryFilters.value++
}

async function goToPage(pageNum: number) {
  if (changingPage.value || listLoading.value || pageNum === page.value?.pageNum) return
  // 路由更新前就锁定翻页操作，避免连续提交触发重复导航。
  changingPage.value = true
  try {
    await changeQuery({ pageNum })
    await nextTick()
    resultsTitle.value?.focus()
  } finally {
    changingPage.value = false
  }
}

function submitPageJump() {
  if (!page.value || changingPage.value || listLoading.value) return
  const input = pageJump.value.trim()
  const target = Number(input)
  const last = page.value.pages
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(target) || target < 1 || target > last) {
    pageJumpError.value = `请输入 1 到 ${last} 之间的整数页码。`
    return
  }
  pageJumpError.value = ''
  pageJump.value = String(target)
  return goToPage(target)
}

function workStatus(status: number) {
  return filters.value?.statuses.find(({ id }) => id === status)?.name ?? '状态未知'
}
</script>

<template>
  <section class="catalog-intro" aria-labelledby="catalog-title">
    <h1 id="catalog-title">{{ kind === 'anime' ? '动画查询' : '书籍查询' }}</h1>
    <div class="catalog-search-group">
    <form class="catalog-search" role="search" aria-label="作品搜索" @submit.prevent="changeQuery({ keyword: keyword.trim() })">
      <label class="catalog-search-field">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4.5 4.5" stroke-linecap="round" />
        </svg>
        <input
          v-model="keyword"
          type="search"
          aria-label="搜索作品" aria-describedby="catalog-search-hint"
          placeholder="搜索作品名、别名、系列或拼音"
          autocomplete="off"
        >
      </label>
      <button class="catalog-primary" type="submit">搜索</button>
    </form>
    <p id="catalog-search-hint">支持拼音首字母，也能搜人物、公司和标签。只在简介中出现的结果按相关性排序时靠后。</p>
    </div>
  </section>
  <div class="catalog-directory">
    <CatalogFilters
      :kind="kind"
      :filters="filters"
      :query="query"
      :active-count="applied.length"
      :loading="filtersLoading"
      :error="filtersError"
      @change="changeQuery"
      @clear="clearQuery"
      @retry="retryFilters++"
    />
    <section class="catalog-results catalog-panel" aria-labelledby="catalog-results-title" :aria-busy="listLoading">
      <header class="catalog-result-head">
        <div class="catalog-result-heading">
          <h2 id="catalog-results-title" ref="resultsTitle" class="catalog-section-title" tabindex="-1">作品目录</h2>
          <p v-if="page" class="catalog-result-count" role="status">
            共 {{ page.total }} {{ kind === 'anime' ? '部' : '本' }}<template v-if="page.pages > 1">
              · 第 {{ page.pageNum }} / {{ page.pages }} 页
            </template>
          </p>
        </div>
        <div class="catalog-options catalog-sort" role="group" aria-label="结果排序">
          <span>排序</span>
          <button
            v-for="option in sortOptions"
            :key="option.value"
            class="catalog-option"
            type="button"
            :title="option.title"
            :aria-pressed="query.sort === option.value"
            @click="changeQuery({ sort: option.value })"
          >{{ option.label }}</button>
        </div>
      </header>
      <div v-if="applied.length" class="catalog-applied" role="group" aria-label="已选条件">
        <button
          v-for="chip in applied"
          :key="chip.key"
          class="catalog-chip"
          type="button"
          :aria-label="`移除条件 ${chip.label}`"
          :title="chip.label"
          @click="changeQuery(chip.clear)"
        ><span>{{ chip.label }}</span><CatalogIcon name="close" /></button>
      </div>
      <div v-if="authRequired" class="catalog-state">
        <h3>登录后查看我的收藏</h3>
        <p>「已收藏」和「未收藏」筛选需要登录公开站账号，登录后继续使用当前条件。</p>
        <button class="catalog-primary" type="button" @click="emit('request-login')">登录</button>
      </div>
      <div v-else-if="listLoading" class="catalog-state" role="status">正在读取作品…</div>
      <div v-else-if="listError" class="catalog-state">
        <h3 role="alert">作品读取失败</h3>
        <p>{{ listError }}</p>
        <button class="catalog-quiet" type="button" @click="retryCatalog">重试</button>
      </div>
      <div v-else-if="!page?.rows.length" class="catalog-state">
        <h3>{{ emptyTitle }}</h3>
        <template v-if="applied.length">
          <p>可以缩短关键词或调整筛选条件。</p>
          <button class="catalog-quiet" type="button" @click="clearQuery">清空条件</button>
        </template>
      </div>
      <template v-else>
        <CatalogWorkRow
          v-for="work in page.rows"
          :key="`${kind}-${work.id}`"
          :kind="kind"
          :work="work"
          :status-label="workStatus(work.status)"
          @edit="openCollectDialog"
        />
        <nav v-if="page.pages > 1" class="catalog-paging" aria-label="结果分页">
          <button
            type="button"
            class="catalog-quiet catalog-page-button"
            aria-label="上一页"
            :disabled="page.pageNum <= 1 || changingPage"
            @click="goToPage(page.pageNum - 1)"
          ><CatalogIcon name="left" /></button>
          <template v-for="number in pageNumbers" :key="number">
            <button
              v-if="typeof number === 'number'"
              class="catalog-quiet catalog-page-button"
              type="button"
              :aria-label="`第 ${number} 页`"
              :aria-current="number === page.pageNum ? 'page' : undefined"
              :disabled="changingPage"
              @click="goToPage(number)"
            >{{ number }}</button>
            <span v-else aria-hidden="true">…</span>
          </template>
          <button
            type="button"
            class="catalog-quiet catalog-page-button"
            aria-label="下一页"
            :disabled="page.pageNum >= page.pages || changingPage"
            @click="goToPage(page.pageNum + 1)"
          ><CatalogIcon name="right" /></button>
          <!-- 单个页码输入框使用表单的原生回车提交。 -->
          <form class="catalog-page-jump" @submit.prevent="submitPageJump">
            <label class="catalog-page-jump-label">
              跳至
              <input
                v-model="pageJump"
                class="catalog-page-input"
                type="text"
                inputmode="numeric"
                enterkeyhint="go"
                autocomplete="off"
                aria-label="跳转页码"
                title="输入页码后按回车"
                :aria-invalid="pageJumpError ? 'true' : undefined"
                :aria-describedby="pageJumpError ? 'catalog-page-jump-error' : undefined"
                :disabled="changingPage"
                @input="pageJumpError = ''"
              >
              页
            </label>
            <p v-if="pageJumpError" id="catalog-page-jump-error" class="catalog-page-jump-error" role="alert">
              {{ pageJumpError }}
            </p>
          </form>
        </nav>
      </template>
    </section>
  </div>

  <CatalogCollectDialog
    v-if="dialogWork"
    :kind="kind"
    :work="dialogWork"
    @close="closeCollectDialog"
    @saved="handleSaved"
  />
</template>
