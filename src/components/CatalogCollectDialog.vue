<script setup lang="ts">
/**
 * 目录行内的收藏编辑弹窗：一次提交收藏状态与个人评分。
 * 选择收藏状态后才显示整星评分；取消收藏会同时移除已保存的个人评分。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { CatalogKind, CatalogWorkRow } from '@/api/catalog'
import { collectionStatusLabels, collectionStatuses, saveCollection } from '@/api/collection'
import type { CollectionState, CollectionStatus } from '@/api/collection'
import { WebAuthError } from '@/api/session'
import CatalogIcon from '@/components/CatalogIcon.vue'
import { usePublicSession } from '@/stores/session'

const props = defineProps<{ kind: CatalogKind; work: CatalogWorkRow }>()
const emit = defineEmits<{ close: []; saved: [state: CollectionState] }>()

const session = usePublicSession()
const dialog = ref<HTMLDialogElement>()
// 编辑已有收藏时带出原状态与评分，取消不写回。
const status = ref<CollectionStatus | null>(props.work.myStatus)
const rating = ref<number | null>(props.work.myRating)
const busy = ref(false)
const error = ref('')
const cancelConfirm = ref(false)
let request: AbortController | undefined

const storedRating = computed(() => props.work.myRating)
const changed = computed(() => status.value !== props.work.myStatus || rating.value !== props.work.myRating)
const canSave = computed(() => status.value !== null && changed.value && !busy.value)
const ratingText = computed(() => rating.value === null ? '未评分' : `${rating.value} 分`)

onMounted(() => dialog.value?.showModal())

onBeforeUnmount(() => request?.abort())

function close() {
  if (!busy.value) emit('close')
}

// Escape 与关闭按钮都不保存草稿。
function onCancel(event: Event) {
  event.preventDefault()
  close()
}

function chooseStatus(value: CollectionStatus) {
  if (busy.value) return
  status.value = value
  cancelConfirm.value = false
}

function chooseRating(value: number) {
  if (busy.value || status.value === null) return
  rating.value = value
}

function clearRating() {
  if (busy.value) return
  rating.value = null
}

async function submit(nextStatus: CollectionStatus | null, nextRating: number | null) {
  const current = session.session
  if (!current || busy.value) return
  busy.value = true
  error.value = ''
  request?.abort()
  const controller = new AbortController()
  request = controller
  try {
    const state = await saveCollection(current.token, props.kind, props.work.id, nextStatus, nextRating, controller.signal)
    if (controller.signal.aborted) return
    emit('saved', state)
  } catch (value) {
    if (controller.signal.aborted) return
    if (value instanceof WebAuthError && value.code === 401) {
      session.signOut()
      error.value = '登录已失效，请重新登录。'
      return
    }
    error.value = value instanceof Error && value.message ? value.message : '保存失败，请稍后重试。'
  } finally {
    if (request === controller) {
      request = undefined
      busy.value = false
    }
  }
}

function save() {
  if (!canSave.value || status.value === null) return
  void submit(status.value, rating.value)
}

// 取消收藏把状态和评分一起清空，服务端按一次提交处理。
function removeCollection() {
  if (busy.value) return
  void submit(null, null)
}
</script>

<template>
  <dialog ref="dialog" class="catalog-collect-dialog" aria-labelledby="collect-dialog-title" @cancel="onCancel">
    <header class="collect-head">
      <h2 id="collect-dialog-title">收藏《{{ work.name }}》</h2>
      <button class="collect-close" type="button" aria-label="关闭收藏弹窗" :disabled="busy" @click="close">
        <CatalogIcon name="close" />
      </button>
    </header>

    <template v-if="!cancelConfirm">
      <h3 class="collect-label">收藏状态</h3>
      <div class="collect-statuses" role="group" aria-label="选择收藏状态">
        <button
          v-for="option in collectionStatuses"
          :key="option"
          class="collect-status"
          type="button"
          :aria-pressed="status === option"
          :disabled="busy"
          @click="chooseStatus(option)"
        >{{ collectionStatusLabels[option] }}</button>
      </div>

      <template v-if="status">
        <div class="collect-rating-head">
          <h3 class="collect-label">我的评分</h3>
          <span class="collect-rating-text" role="status">{{ ratingText }}</span>
        </div>
        <div class="collect-stars" role="group" aria-label="我的评分，1 至 10 分">
          <button
            v-for="value in 10"
            :key="value"
            class="collect-star"
            :class="{ 'is-on': rating !== null && value <= rating }"
            type="button"
            :aria-label="`${value} 分`"
            :aria-pressed="rating === value"
            :disabled="busy"
            @click="chooseRating(value)"
          ><CatalogIcon name="star" /></button>
        </div>
        <button v-if="rating !== null" class="collect-clear" type="button" :disabled="busy" @click="clearRating">
          清除评分
        </button>
      </template>
      <p v-else class="collect-hint">先选择收藏状态，再给这部作品评分。</p>

      <p v-if="error" class="collect-error" role="alert">{{ error }}</p>

      <footer class="collect-actions">
        <button v-if="work.myStatus" class="collect-remove" type="button" :disabled="busy" @click="cancelConfirm = true">
          取消收藏
        </button>
        <span class="collect-spacer"></span>
        <button class="collect-cancel" type="button" :disabled="busy" @click="close">取消</button>
        <button class="collect-save" type="button" :disabled="!canSave" @click="save">
          {{ busy ? '保存中…' : '保存' }}
        </button>
      </footer>
    </template>

    <template v-else>
      <p class="collect-warning">
        {{ storedRating !== null ? `取消收藏会同时清除你的 ${storedRating} 分评分。` : '取消收藏后，这部作品会从「已收藏」中移除。' }}
      </p>
      <p v-if="error" class="collect-error" role="alert">{{ error }}</p>
      <footer class="collect-actions">
        <span class="collect-spacer"></span>
        <button class="collect-cancel" type="button" :disabled="busy" @click="cancelConfirm = false">保留收藏</button>
        <button class="collect-remove-confirm" type="button" :disabled="busy" @click="removeCollection">
          {{ busy ? '正在取消…' : '确认取消收藏' }}
        </button>
      </footer>
    </template>
  </dialog>
</template>
