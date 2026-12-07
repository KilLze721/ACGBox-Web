<script setup lang="ts">
/**
 * 作品详情评论区：游客可分页读取，登录后可发表评论并删除本人评论。
 * 正文按纯文本渲染并保留换行；切换作品或退出登录时中止旧请求并清理草稿。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import type { CatalogKind } from '@/api/catalog'
import { createComment, deleteComment, getComments } from '@/api/comments'
import type { CommentRow } from '@/api/comments'
import { WebAuthError } from '@/api/session'
import CatalogIcon from '@/components/CatalogIcon.vue'
import PublicAvatar from '@/components/PublicAvatar.vue'
import { usePublicSession } from '@/stores/session'

const props = defineProps<{ kind: CatalogKind; workId: number }>()
const emit = defineEmits<{ 'request-login': [] }>()

const session = usePublicSession()
const rows = ref<CommentRow[]>([])
const total = ref(0)
const page = ref(1)
const totalPages = ref(0)
const loading = ref(false)
const error = ref('')
const retry = ref(0)

const content = ref('')
const submitting = ref(false)
const submitError = ref('')
const retryAfter = ref(0)
const length = computed(() => [...content.value].length)

const deleteDialog = ref<HTMLDialogElement>()
const deleteTarget = ref<CommentRow | null>(null)
const deleting = ref(false)
const deleteError = ref('')

let listRequest: AbortController | undefined
let submitRequest: AbortController | undefined
let deleteRequest: AbortController | undefined
let countdownTimer: number | undefined

const signedIn = computed(() => session.signedIn)
const canSubmit = computed(() => signedIn.value && !submitting.value && retryAfter.value === 0 &&
  length.value > 0 && length.value <= 500)
const totalText = computed(() => `共 ${total.value} 条评论`)
const pageNumbers = computed(() => {
  const last = totalPages.value
  const current = page.value
  const pages = [...new Set([1, current - 1, current, current + 1, last])]
    .filter((number) => number >= 1 && number <= last)
  return pages.flatMap((number, index) =>
    (pages[index - 1] ?? number) < number - 1 ? [`gap-${number}`, number] : [number],
  )
})

function messageOf(value: unknown, fallback: string) {
  return value instanceof Error && value.message.trim() ? value.message : fallback
}

// 令牌失效统一回到游客，评论区随后按游客状态显示。
function expire(value: unknown) {
  if (!(value instanceof WebAuthError) || value.code !== 401) return false
  session.signOut()
  return true
}

function stopCountdown() {
  window.clearInterval(countdownTimer)
  countdownTimer = undefined
  retryAfter.value = 0
}

function startCountdown(seconds: number) {
  stopCountdown()
  retryAfter.value = Math.max(1, Math.ceil(seconds))
  countdownTimer = window.setInterval(() => {
    retryAfter.value -= 1
    if (retryAfter.value <= 0) stopCountdown()
  }, 1000)
}

async function load() {
  listRequest?.abort()
  const request = new AbortController()
  listRequest = request
  loading.value = true
  error.value = ''
  try {
    const result = await getComments(props.kind, props.workId, page.value, request.signal)
    if (request.signal.aborted) return
    rows.value = result.rows
    total.value = result.total
    totalPages.value = result.totalPages
    // 删除末条后可能停留在已不存在的页码，退回最后一页。
    if (page.value > 1 && result.totalPages > 0 && page.value > result.totalPages) {
      page.value = result.totalPages
    }
  } catch (value) {
    if (!request.signal.aborted) error.value = messageOf(value, '评论读取失败，请稍后重试。')
  } finally {
    if (listRequest === request) loading.value = false
  }
}

watch([() => props.kind, () => props.workId], () => {
  content.value = ''
  submitError.value = ''
  stopCountdown()
  deleteDialog.value?.close()
  deleteTarget.value = null
  if (page.value !== 1) page.value = 1
  else void load()
}, { immediate: true })
watch(page, () => { void load() })
watch(retry, () => { void load() })

async function submit() {
  if (!signedIn.value) {
    emit('request-login')
    return
  }
  if (!canSubmit.value) return
  const token = session.session?.token
  if (!token) {
    emit('request-login')
    return
  }
  const value = content.value.trim()
  if (!value) {
    submitError.value = '请输入评论内容。'
    return
  }
  if ([...value].length > 500) {
    submitError.value = '评论最多 500 个字符。'
    return
  }
  submitRequest?.abort()
  const request = new AbortController()
  submitRequest = request
  submitting.value = true
  submitError.value = ''
  try {
    await createComment(token, props.kind, props.workId, value, request.signal)
    if (request.signal.aborted) return
    content.value = ''
    // 新评论排在最前，回到第一页查看。
    if (page.value !== 1) page.value = 1
    else await load()
  } catch (value_) {
    if (request.signal.aborted) return
    if (value_ instanceof WebAuthError && value_.code === 429) {
      startCountdown(value_.retryAfterSeconds ?? 10)
      submitError.value = value_.message
      return
    }
    if (expire(value_)) {
      submitError.value = '登录已失效，请重新登录。'
      return
    }
    submitError.value = messageOf(value_, '评论提交失败，请稍后重试。')
  } finally {
    if (submitRequest === request) submitting.value = false
  }
}

function requestDelete(row: CommentRow) {
  deleteTarget.value = row
  deleteError.value = ''
  deleteDialog.value?.showModal()
}

function closeDelete() {
  if (deleting.value) return
  deleteDialog.value?.close()
  deleteTarget.value = null
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  const token = session.session?.token
  if (!token) {
    emit('request-login')
    return
  }
  deleting.value = true
  deleteError.value = ''
  deleteRequest?.abort()
  const request = new AbortController()
  deleteRequest = request
  try {
    await deleteComment(token, target.id, request.signal)
    if (request.signal.aborted) return
    deleteDialog.value?.close()
    deleteTarget.value = null
    // 当前页删空时退回上一页，其余情况重新读取当前页。
    if (rows.value.length === 1 && page.value > 1) page.value -= 1
    else await load()
  } catch (value) {
    if (request.signal.aborted) return
    if (expire(value)) {
      deleteDialog.value?.close()
      deleteTarget.value = null
      return
    }
    deleteError.value = messageOf(value, '删除失败，请稍后重试。')
  } finally {
    if (deleteRequest === request) deleting.value = false
  }
}

// 账号标识一律按字符串比较，避免 bigint 转换数值后失真。
function isOwn(row: CommentRow) {
  return session.signedIn && String(session.user?.id ?? '') === row.authorId
}

function displayName(row: CommentRow) {
  return row.nickname?.trim() || row.username
}

function authorLink(row: CommentRow) {
  return { name: 'user-profile', params: { userId: row.authorId } }
}

function timeText(value: string) {
  return value.replace('T', ' ').slice(0, 16)
}

function goToPage(next: number) {
  if (next < 1 || next === page.value) return
  page.value = next
}

onBeforeUnmount(() => {
  listRequest?.abort()
  submitRequest?.abort()
  deleteRequest?.abort()
  stopCountdown()
})
</script>

<template>
  <section class="detail-comments" aria-labelledby="comment-title">
    <header class="detail-comment-head">
      <h2 id="comment-title">评论</h2>
      <p class="detail-comment-count" role="status">{{ loading ? '正在读取…' : totalText }}</p>
      <button class="catalog-quiet detail-comment-refresh" type="button" :disabled="loading" @click="retry += 1">
        刷新
      </button>
    </header>

    <div v-if="!signedIn" class="detail-comment-gate">
      <p>登录后可以发表评论。</p>
      <button class="detail-action" type="button" @click="emit('request-login')">登录后发表评论</button>
    </div>
    <form v-else class="detail-comment-form" @submit.prevent="submit">
      <label class="detail-comment-label" for="comment-content">发表评论</label>
      <textarea
        id="comment-content"
        v-model="content"
        class="detail-comment-input"
        rows="3"
        placeholder="写下你对这部作品的看法…"
        :aria-invalid="length > 500 ? 'true' : undefined"
      ></textarea>
      <div class="detail-comment-tools">
        <span class="detail-comment-hint">纯文本，换行会保留</span>
        <span class="detail-comment-length" :class="{ 'is-over': length > 500 }">{{ length }} / 500</span>
        <button class="detail-action" type="submit" :disabled="!canSubmit">
          {{ submitting ? '正在发表…' : '发表评论' }}
        </button>
      </div>
      <p v-if="submitError" class="detail-comment-error" role="alert">
        {{ submitError }}<span v-if="retryAfter > 0">请在 {{ retryAfter }} 秒后重试。</span>
      </p>
    </form>

    <p v-if="loading && !rows.length" class="detail-comment-state" role="status">正在读取评论…</p>
    <div v-else-if="error" class="detail-comment-state">
      <p role="alert">{{ error }}</p>
      <button class="catalog-quiet" type="button" @click="retry += 1">重试</button>
    </div>
    <p v-else-if="!rows.length" class="detail-comment-state">还没有评论，来发表第一条吧。</p>
    <ul v-else class="detail-comment-list">
      <li v-for="row in rows" :key="row.id" class="detail-comment">
        <RouterLink class="detail-comment-avatar" :to="authorLink(row)" :aria-label="`查看 ${displayName(row)} 的个人主页`">
          <PublicAvatar :url="row.avatarUrl" />
        </RouterLink>
        <div class="detail-comment-body">
          <div class="detail-comment-meta">
            <RouterLink class="detail-comment-author" :to="authorLink(row)">{{ displayName(row) }}</RouterLink>
            <time :datetime="row.createdAt">{{ timeText(row.createdAt) }}</time>
            <button v-if="isOwn(row)" class="detail-comment-delete" type="button" @click="requestDelete(row)">
              删除
            </button>
          </div>
          <p class="detail-comment-text">{{ row.content }}</p>
        </div>
      </li>
    </ul>

    <nav v-if="totalPages > 1" class="catalog-paging detail-comment-paging" aria-label="评论分页">
      <button
        class="catalog-quiet catalog-page-button"
        type="button"
        aria-label="上一页"
        :disabled="page <= 1"
        @click="goToPage(page - 1)"
      ><CatalogIcon name="left" /></button>
      <template v-for="number in pageNumbers" :key="number">
        <button
          v-if="typeof number === 'number'"
          class="catalog-quiet catalog-page-button"
          type="button"
          :aria-label="`第 ${number} 页`"
          :aria-current="number === page ? 'page' : undefined"
          :disabled="loading"
          @click="goToPage(number)"
        >{{ number }}</button>
        <span v-else aria-hidden="true">…</span>
      </template>
      <button
        class="catalog-quiet catalog-page-button"
        type="button"
        aria-label="下一页"
        :disabled="page >= totalPages"
        @click="goToPage(page + 1)"
      ><CatalogIcon name="right" /></button>
    </nav>

    <dialog ref="deleteDialog" class="detail-confirm detail-comment-confirm" aria-labelledby="comment-delete-title" @cancel.prevent="closeDelete">
      <h2 id="comment-delete-title">删除这条评论？</h2>
      <p>删除后无法恢复，其他人将看不到这条评论。</p>
      <p v-if="deleteError" class="detail-comment-error" role="alert">{{ deleteError }}</p>
      <div class="detail-confirm-actions">
        <button type="button" :disabled="deleting" @click="closeDelete">保留评论</button>
        <button class="detail-confirm-danger" type="button" :disabled="deleting" @click="confirmDelete">
          {{ deleting ? '正在删除…' : '确认删除' }}
        </button>
      </div>
    </dialog>
  </section>
</template>
