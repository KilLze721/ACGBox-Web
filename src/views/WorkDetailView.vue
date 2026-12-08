<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { getCatalogDetail } from '@/api/catalog'
import type { CatalogKind, CatalogWorkDetail } from '@/api/catalog'
import type { LoginOutcome } from '@/api/session'
import { catalogRouteQuery, readCatalogQuery } from '@/catalogQuery'
import CatalogCover from '@/components/CatalogCover.vue'
import CatalogIcon from '@/components/CatalogIcon.vue'
import CommentSection from '@/components/CommentSection.vue'
import DetailEngagement from '@/components/DetailEngagement.vue'

// 目录页在登录弹窗关闭后回传结果，评论区据此决定是否继续游客的点赞意图。
defineProps<{ loginOutcome?: LoginOutcome | null }>()
const emit = defineEmits<{ 'request-login': [] }>()

const route = useRoute()
const router = useRouter()
const kind = computed<CatalogKind>(() => route.params.kind === 'book' ? 'book' : 'anime')
const id = computed(() => String(route.params.id ?? ''))
const anime = computed(() => kind.value === 'anime')
const kindLabel = computed(() => anime.value ? '动画' : '书籍')
const detail = ref<CatalogWorkDetail | null>(null)
const state = ref<'loading' | 'ready' | 'missing' | 'error'>('loading')
const detailError = ref('')
const retry = ref(0)
const summary = ref<HTMLElement>()
const summaryCopy = ref<HTMLElement>()
const expanded = ref(false)
const canExpand = ref(false)
const copyStatus = ref('')
const copyAddress = ref('')
const statuses = {
  anime: ['', '未放送', '放送中', '已完结', '其他'],
  book: ['其他', '未发表', '连载中', '已完结', '暂停中', '已终止'],
}

// 只恢复站内目录及合法查询，直达详情时返回作品所属分类。
const origin = computed(() => {
  const from = route.query.from
  if (typeof from === 'string' && /^\/(anime|book)(?:\?[^#]*)?$/.test(from)) {
    const resolved = router.resolve(from)
    if (resolved.name === 'anime' || resolved.name === 'book') {
      const name = resolved.name
      return { name, query: catalogRouteQuery(name, readCatalogQuery(name, resolved.query)) }
    }
  }
  return { name: kind.value, query: {} }
})
const backLabel = computed(() => origin.value.name === 'anime' ? '返回动画目录' : '返回书籍目录')

function detailLink(target: CatalogKind, workId: number | string) {
  return { name: 'work-detail', params: { kind: target, id: workId } }
}

function relatedLink(work: CatalogWorkDetail['relatedWorks'][number]) {
  return {
    ...detailLink(work.targetType === 'BOOK' ? 'book' : 'anime', work.id),
    query: { from: router.resolve(origin.value).fullPath },
  }
}

const facts = computed(() => {
  const work = detail.value
  if (!work) return []
  const status = statuses[kind.value][work.status] || '状态未知'
  // 日期缺失时保留字段，与目录统一显示「日期未知」。
  const date = (anime.value ? work.airDate : work.publishDate) || '日期未知'
  const fields: [string, string | number | null | undefined][] = [
    [anime.value ? '放送日期' : '首次发表', date],
    anime.value ? ['放送状态', status] : ['连载状态', status],
    anime.value ? ['放送类型', work.broadcastType?.name] : ['书籍类型', work.bookType?.name],
    ['改编类型', work.adaptationType?.name],
    ['地区', work.region?.name],
    ['集数', anime.value ? work.episodeCount : undefined],
    ['卷数', anime.value ? undefined : work.volumeCount],
    ['章节数', anime.value ? undefined : work.chapterCount],
  ]
  return fields.filter(([, value]) => value != null && value !== '')
})

// 只把合法的 HTTP(S) 地址作为可点击的外链。
const externalLinks = computed(() => (detail.value?.externalLinks ?? []).flatMap((link) => {
  let url: URL
  try {
    url = new URL(link.url)
  } catch {
    return []
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return []
  return [{ url: url.href, title: link.title?.trim() || url.hostname, host: url.hostname }]
}))

// 快速切到同系列作品时，取消旧请求和旧页面反馈。
watch([kind, id, retry], async ([target, workId], _, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  state.value = 'loading'
  detailError.value = ''
  detail.value = null
  expanded.value = false
  canExpand.value = false
  copyStatus.value = ''
  copyAddress.value = ''
  document.title = '作品详情 · ACGBox'
  if (!/^\d+$/.test(workId) || Number(workId) < 1 || Number(workId) > 2_147_483_647) {
    state.value = 'missing'
    return
  }
  try {
    const result = await getCatalogDetail(target, workId, controller.signal)
    if (controller.signal.aborted) return
    detail.value = result
    state.value = result ? 'ready' : 'missing'
    if (result) document.title = `${result.name} · ACGBox`
  } catch (error) {
    if (!controller.signal.aborted) {
      detailError.value = error instanceof Error ? error.message : '请稍后重试。'
      state.value = 'error'
    }
  }
}, { immediate: true })

// 测量正文实际高度，随断点、文本换行和字体变化更新展开入口。
watch([summary, summaryCopy], ([body, text], _, onCleanup) => {
  if (!body || !text) return
  const measure = () => {
    const style = getComputedStyle(body)
    const limit = Number(style.getPropertyValue('--summary-lines')) * Number.parseFloat(style.lineHeight)
    canExpand.value = text.getBoundingClientRect().height > limit + 1
    if (!canExpand.value) expanded.value = false
  }
  const observer = new ResizeObserver(measure)
  observer.observe(body)
  observer.observe(text)
  onCleanup(() => observer.disconnect())
  measure()
}, { flush: 'post' })

async function copyLink() {
  const work = detail.value
  if (!work) return
  // 复制作品直达地址，去掉目录来源和浏览历史筛选参数。
  const address = new URL(router.resolve(detailLink(kind.value, work.id)).href, window.location.origin).href
  try {
    await navigator.clipboard.writeText(address)
    if (detail.value === work) copyStatus.value = '链接已复制。'
  } catch {
    if (detail.value !== work) return
    copyStatus.value = '无法自动复制，请手动复制以下地址。'
    copyAddress.value = address
  }
}
</script>

<template>
  <div class="work-detail">
    <nav class="detail-nav" aria-label="作品详情导航">
      <RouterLink class="detail-back" :to="origin">
        <CatalogIcon name="back" />{{ backLabel }}
      </RouterLink>
      <span>{{ kindLabel }}详情</span>
    </nav>

    <div v-if="state === 'loading'" class="detail-state catalog-panel" role="status">
      <h1>正在读取作品</h1>
      <progress aria-label="正在读取作品"></progress>
    </div>
    <div v-else-if="state === 'missing'" class="detail-state catalog-panel">
      <h1>作品不可访问</h1>
      <p>作品可能已下架，或链接有误。</p>
    </div>
    <div v-else-if="state === 'error'" class="detail-state catalog-panel">
      <h1 role="alert">作品读取失败</h1>
        <p>{{ detailError }}</p>
      <button type="button" class="catalog-quiet" @click="retry++">重试</button>
    </div>

    <article v-else-if="detail" class="detail-layout" aria-labelledby="detail-title">
      <div class="detail-hero">
        <header class="detail-heading">
          <div class="detail-heading-top">
            <span>{{ kindLabel }}</span>
            <button class="detail-action" type="button" @click="copyLink">
              <CatalogIcon name="copy" />复制链接
            </button>
          </div>
          <h1 id="detail-title">{{ detail.name }}</h1>
          <p v-if="detail.aliasNames.length" class="detail-alias">{{ detail.aliasNames.join(' · ') }}</p>
          <p class="detail-copy-status" role="status">{{ copyStatus }}</p>
          <textarea v-if="copyAddress" class="detail-copy-address" readonly :value="copyAddress" aria-label="作品直达地址" />
        </header>
        <div class="detail-poster">
          <CatalogCover :src="detail.coverImageUrl" :alt="`${detail.name}封面`" eager />
        </div>
        <dl class="detail-facts" aria-label="作品资料">
          <div v-for="[label, value] in facts" :key="label">
            <dt>{{ label }}</dt>
            <dd>{{ value }}</dd>
          </div>
        </dl>
        <section class="detail-summary" aria-labelledby="detail-summary-title">
          <h2 id="detail-summary-title">作品简介</h2>
          <div id="detail-summary-copy" ref="summary" class="detail-summary-copy" :class="{ 'is-expanded': expanded }">
            <p ref="summaryCopy">{{ detail.description?.trim() || '暂无简介。' }}</p>
          </div>
          <button
            v-if="canExpand"
            class="detail-action detail-summary-toggle"
            type="button"
            aria-controls="detail-summary-copy"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >{{ expanded ? '收起简介' : '展开简介' }}<CatalogIcon name="down" /></button>
        </section>
      </div>

      <aside class="detail-rail" aria-label="收藏、评分与关联资料">
        <DetailEngagement :kind="kind" :work-id="detail.id" @request-login="emit('request-login')" />
        <section v-if="detail.persons.length">
          <h2>人物与职责</h2>
          <dl class="detail-credits">
            <div v-for="(person, index) in detail.persons" :key="index">
              <dt>{{ person.role || '职责未注明' }}</dt>
              <dd>{{ person.personName }}</dd>
            </div>
          </dl>
        </section>
        <section v-if="detail.companies.length">
          <h2>公司与角色</h2>
          <dl class="detail-credits">
            <div v-for="(company, index) in detail.companies" :key="index">
              <dt>{{ company.role || '角色未注明' }}</dt>
              <dd>{{ company.companyName }}</dd>
            </div>
          </dl>
        </section>
        <section v-if="detail.tags.length">
          <h2>标签</h2>
          <ul class="detail-tags">
            <li v-for="tag in detail.tags" :key="tag.id">
              <RouterLink :to="{ name: kind, query: { tagIds: tag.id } }" :aria-label="`按「${tag.name}」筛选${kindLabel}`">
                {{ tag.name }}
              </RouterLink>
            </li>
          </ul>
        </section>
        <section v-if="externalLinks.length">
          <div class="detail-link-heading"><h2>外部链接</h2><small>在新标签页打开</small></div>
          <ul class="detail-link-list">
            <li v-for="(link, index) in externalLinks" :key="index">
              <a class="detail-external-link" :href="link.url" target="_blank" rel="noopener noreferrer">
                <span>{{ link.title }}<small>{{ link.host }}</small></span>
                <CatalogIcon name="external" />
              </a>
            </li>
          </ul>
        </section>
      </aside>

      <section v-if="detail.series || detail.relatedWorks.length" class="detail-series">
        <h2>同系列作品</h2>
        <p v-if="detail.series">所属系列：{{ detail.series.name }}</p>
        <ul v-if="detail.relatedWorks.length" class="detail-series-items">
          <li v-for="work in detail.relatedWorks" :key="`${work.targetType}-${work.id}`">
            <RouterLink class="detail-series-link" :to="relatedLink(work)">
              <span aria-hidden="true"><CatalogCover :src="work.coverImageUrl" alt="" /></span>
              <span>
                <strong>{{ work.name }}</strong>
                <small>{{ [work.targetType === 'BOOK' ? '书籍' : '动画', (work.bookType ?? work.broadcastType)?.name, (work.publishDate ?? work.airDate)?.slice(0, 4)].filter(Boolean).join(' · ') }}</small>
              </span>
              <CatalogIcon name="right" />
            </RouterLink>
          </li>
        </ul>
        <p v-else>暂无其他公开作品。</p>
      </section>
    </article>

    <CommentSection
      v-if="detail"
      :kind="kind"
      :work-id="detail.id"
      :login-outcome="loginOutcome"
      @request-login="emit('request-login')"
    />
  </div>
</template>

<style src="@/assets/work-detail.css"></style>
