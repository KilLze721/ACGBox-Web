<script setup lang="ts">
/**
 * 作品详情的收藏、我的评分与社区评分。
 * 游客可读社区统计并从收藏按钮进入登录；写操作失败保留原状态并显示提示。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  collectionStatuses,
  getCollection,
  getRatingSummary,
  saveCollectionRating,
  saveCollectionStatus,
} from '@/api/collection'
import type { CollectionStatus, RatingSummary } from '@/api/collection'
import type { CatalogKind } from '@/api/catalog'
import { WebAuthError } from '@/api/session'
import CatalogIcon from '@/components/CatalogIcon.vue'
import { usePublicSession } from '@/stores/session'

const props = defineProps<{ kind: CatalogKind; workId: number }>()
const emit = defineEmits<{ 'request-login': [] }>()

const session = usePublicSession()
const status = ref<CollectionStatus | null>(null)
const rating = ref<number | null>(null)
const personalLoading = ref(false)
const personalError = ref('')
const personalRetry = ref(0)
const busy = ref(false)
const summary = ref<RatingSummary | null>(null)
const summaryLoading = ref(false)
const summaryError = ref('')
const summaryRetry = ref(0)
const confirmDialog = ref<HTMLDialogElement>()

let personalRequest: AbortController | undefined
let summaryRequest: AbortController | undefined
let writeRequest: AbortController | undefined

// 动画用想看/在看/看过，书籍对应想读/在读/读过，其余状态两类通用。
const statusLabels = computed<Record<CollectionStatus, string>>(() => props.kind === 'anime'
  ? { WANT: '想看', DOING: '在看', DONE: '看过', ON_HOLD: '搁置', DROPPED: '抛弃' }
  : { WANT: '想读', DOING: '在读', DONE: '读过', ON_HOLD: '搁置', DROPPED: '抛弃' })
const statusOptions = computed(() => collectionStatuses.map((value) => ({ value, label: statusLabels.value[value] })))
const statusText = computed(() => {
  if (!session.signedIn) return '登录后可设置'
  if (personalLoading.value) return '读取中…'
  return status.value ? statusLabels.value[status.value] : '未收藏'
})
const ratingText = computed(() => rating.value === null ? '未评分' : `${rating.value} 分`)
// 只有已收藏的登录用户才显示我的评分，未收藏时整块隐藏。
const canRate = computed(() => session.signedIn && status.value !== null)
const averageText = computed(() => summary.value?.average?.toFixed(1) ?? '—')
const distributionLabel = computed(() => {
  const counts = summary.value?.distribution ?? []
  return `评分分布：${counts.map((count, index) => `${index + 1} 分 ${count} 人`).join('，')}`
})

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback
}

// 令牌失效时回到游客状态，页面继续展示公开资料与社区评分。
function expire(error: unknown) {
  if (!(error instanceof WebAuthError) || error.code !== 401) return false
  session.signOut()
  personalError.value = '登录已失效，请重新登录。'
  return true
}

async function loadPersonal() {
  personalRequest?.abort()
  personalError.value = ''
  const current = session.session
  if (!current) {
    status.value = null
    rating.value = null
    personalLoading.value = false
    return
  }
  const request = new AbortController()
  personalRequest = request
  personalLoading.value = true
  try {
    const state = await getCollection(current.token, props.kind, props.workId, request.signal)
    if (request.signal.aborted || session.session?.token !== current.token) return
    status.value = state.status
    rating.value = state.rating
  } catch (error) {
    if (request.signal.aborted) return
    if (!expire(error)) personalError.value = messageOf(error, '收藏状态读取失败，请稍后重试。')
  } finally {
    if (personalRequest === request) {
      personalRequest = undefined
      personalLoading.value = false
    }
  }
}

async function loadSummary() {
  summaryRequest?.abort()
  const request = new AbortController()
  summaryRequest = request
  // 已有统计时保持展示，写操作后的刷新不闪回加载态。
  summaryLoading.value = summary.value === null
  summaryError.value = ''
  try {
    const result = await getRatingSummary(props.kind, props.workId, request.signal)
    if (!request.signal.aborted) summary.value = result
  } catch (error) {
    if (!request.signal.aborted) summaryError.value = messageOf(error, '社区评分读取失败，请稍后重试。')
  } finally {
    if (summaryRequest === request) summaryLoading.value = false
  }
}

watch(
  [() => props.kind, () => props.workId, () => session.session?.token, personalRetry],
  () => { void loadPersonal() },
  { immediate: true },
)

// 换作品时清掉上一部作品的社区统计，再用新作品的接口结果替换。
watch([() => props.kind, () => props.workId], () => { summary.value = null })
watch(
  [() => props.kind, () => props.workId, summaryRetry],
  () => { void loadSummary() },
  { immediate: true },
)

onBeforeUnmount(() => {
  personalRequest?.abort()
  summaryRequest?.abort()
  writeRequest?.abort()
})

// 写操作统一收口：成功后同步状态并刷新社区统计，失败保留原状态。
async function submitWrite(run: (token: string, signal: AbortSignal) => Promise<{ status: CollectionStatus | null; rating: number | null }>) {
  const current = session.session
  if (!current || busy.value) return
  busy.value = true
  personalError.value = ''
  const request = new AbortController()
  writeRequest = request
  try {
    const next = await run(current.token, request.signal)
    if (request.signal.aborted || session.session?.token !== current.token) return
    status.value = next.status
    rating.value = next.rating
    void loadSummary()
  } catch (error) {
    if (request.signal.aborted || session.session?.token !== current.token) return
    if (!expire(error)) personalError.value = messageOf(error, '操作失败，请稍后重试。')
  } finally {
    if (writeRequest === request) {
      writeRequest = undefined
      busy.value = false
    }
  }
}

function chooseStatus(next: CollectionStatus) {
  if (!session.signedIn) {
    emit('request-login')
    return
  }
  if (busy.value || personalLoading.value || status.value === next) return
  void submitWrite((token, signal) => saveCollectionStatus(token, props.kind, props.workId, next, signal))
}

function chooseRating(value: number) {
  if (!session.signedIn) {
    emit('request-login')
    return
  }
  if (!canRate.value || busy.value || personalLoading.value || rating.value === value) return
  void submitWrite((token, signal) => saveCollectionRating(token, props.kind, props.workId, value, signal))
}

function clearRating() {
  if (!canRate.value || busy.value || personalLoading.value || rating.value === null) return
  void submitWrite((token, signal) => saveCollectionRating(token, props.kind, props.workId, null, signal))
}

// 已有评分时先确认，取消收藏会连同评分一起清除；没有评分直接提交。
function requestCancelCollection() {
  if (!session.signedIn || busy.value || personalLoading.value || !status.value) return
  if (rating.value === null) {
    void cancelCollection()
    return
  }
  confirmDialog.value?.showModal()
}

function cancelCollection() {
  confirmDialog.value?.close()
  void submitWrite((token, signal) => saveCollectionStatus(token, props.kind, props.workId, null, signal))
}

function barHeight(count: number) {
  const peak = Math.max(...(summary.value?.distribution ?? [0]))
  return count && peak ? `${Math.max(5, Math.round((count / peak) * 100))}%` : '0%'
}
</script>

<template>
  <dialog ref="confirmDialog" class="detail-confirm" aria-labelledby="cancel-collection-title">
    <h2 id="cancel-collection-title">取消收藏？</h2>
    <p>取消收藏会同时清除你的 {{ rating }} 分评分。</p>
    <div class="detail-confirm-actions">
      <button class="detail-confirm-cancel" type="button" autofocus @click="confirmDialog?.close()">保留收藏</button>
      <button class="detail-confirm-danger" type="button" :disabled="busy" @click="cancelCollection">确认取消</button>
    </div>
  </dialog>

  <section class="detail-personal" aria-labelledby="favorite-heading">
    <div class="detail-personal-head">
      <h2 id="favorite-heading"><CatalogIcon name="heart" />收藏状态</h2>
      <p role="status">{{ statusText }}</p>
    </div>
    <div class="detail-statuses" role="group" aria-label="选择收藏状态">
      <button
        v-for="option in statusOptions"
        :key="option.value"
        class="detail-status"
        type="button"
        :aria-pressed="status === option.value"
        :disabled="busy || personalLoading"
        @click="chooseStatus(option.value)"
      >{{ option.label }}</button>
    </div>
    <p v-if="!session.signedIn" class="detail-hint">登录后可设置收藏状态，游客可以正常浏览。</p>
    <p v-else-if="!personalLoading && !status" class="detail-hint">收藏后即可给这部作品评分。</p>
    <button
      v-if="status"
      class="detail-action detail-personal-clear"
      type="button"
      :disabled="busy"
      @click="requestCancelCollection"
    >取消收藏</button>
    <p v-if="personalError" class="detail-error" role="alert">
      {{ personalError }}
      <button v-if="!session.signedIn" class="detail-action" type="button" @click="emit('request-login')">登录</button>
      <button v-else class="detail-action" type="button" :disabled="busy" @click="personalRetry++">重试</button>
    </p>
  </section>

  <section v-if="canRate" class="detail-personal" aria-labelledby="score-heading">
    <div class="detail-personal-head">
      <h2 id="score-heading">我的评分</h2>
      <p role="status">{{ busy ? '保存中…' : ratingText }}</p>
    </div>
    <div class="detail-stars" role="group" aria-label="我的评分，1 至 10 分">
      <button
        v-for="value in 10"
        :key="value"
        class="detail-star"
        :class="{ 'is-on': rating !== null && value <= rating }"
        type="button"
        :aria-label="`${value} 分`"
        :aria-pressed="rating === value"
        :disabled="busy"
        @click="chooseRating(value)"
      ><CatalogIcon name="star" /></button>
    </div>
    <button v-if="rating !== null" class="detail-action" type="button" :disabled="busy" @click="clearRating">清除评分</button>
  </section>

  <section class="detail-personal" aria-labelledby="community-heading">
    <div class="detail-personal-head">
      <h2 id="community-heading">社区评分</h2>
    </div>
    <p v-if="summaryLoading" class="detail-hint" role="status">正在读取社区评分…</p>
    <p v-else-if="summaryError" class="detail-hint">
      <span class="detail-error">{{ summaryError }}</span>
      <button class="detail-action" type="button" @click="summaryRetry++">重试</button>
    </p>
    <p v-else-if="!summary?.count" class="detail-hint">暂无社区评分。</p>
    <template v-else>
      <div
        class="detail-community-total"
        role="status"
        :aria-label="`${averageText} 分，共 ${summary.count} 人评分`"
      >
        <strong>{{ averageText }}</strong><small>/ 10</small><small>{{ summary.count }} 人评分</small>
      </div>
      <ul class="detail-chart" role="img" :aria-label="distributionLabel">
        <li v-for="(count, index) in summary.distribution" :key="index" :title="`${index + 1} 分：${count} 人`">
          <span class="detail-bar-track"><span class="detail-bar" :style="{ height: barHeight(count) }"></span></span>
          <span>{{ index + 1 }}</span>
        </li>
      </ul>
    </template>
  </section>
</template>
