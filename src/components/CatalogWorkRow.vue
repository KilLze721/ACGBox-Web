<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import type { CatalogKind, CatalogWorkRow } from '@/api/catalog'
import { collectionStatusLabels } from '@/api/collection'
import CatalogCover from '@/components/CatalogCover.vue'
import CatalogIcon from '@/components/CatalogIcon.vue'

const props = defineProps<{ kind: CatalogKind; work: CatalogWorkRow; statusLabel: string }>()
// 收藏状态与评分统一由目录页弹窗编辑，行内按钮只发出编辑请求。
const emit = defineEmits<{ edit: [work: CatalogWorkRow] }>()
const route = useRoute()
const date = computed(() => props.kind === 'anime' ? props.work.airDate : props.work.publishDate)
const type = computed(() => props.kind === 'anime' ? props.work.broadcastType : props.work.bookType)
const credits = computed(() => [
  ...new Set([
    ...props.work.persons.map(({ personName }) => personName),
    ...props.work.companies.map(({ companyName }) => companyName),
  ]),
].filter(Boolean).join(' · '))
// 社区均分保留一位小数，无人评分时不显示人数。
const communityText = computed(() => props.work.average === null
  ? '暂无评分'
  : `${props.work.average.toFixed(1)} 分 · ${props.work.ratingCount} 人`)
const collectText = computed(() => props.work.myStatus ? collectionStatusLabels[props.work.myStatus] : '加入收藏')
const collectLabel = computed(() => props.work.myStatus
  ? `编辑《${props.work.name}》的收藏状态，当前${collectionStatusLabels[props.work.myStatus]}`
  : `收藏《${props.work.name}》`)
const ratingText = computed(() => props.work.myRating === null ? '未评分' : `${props.work.myRating} 分`)

// 封面与名称使用同一详情地址，附带当前目录条件用于返回。
const detailPath = computed(() => ({
  name: 'work-detail',
  params: { kind: props.kind, id: props.work.id },
  query: { from: route.fullPath },
}))
</script>

<template>
  <article class="catalog-work">
    <RouterLink class="catalog-work-cover" :to="detailPath" :aria-label="`查看《${work.name}》详情`">
      <CatalogCover :src="work.coverImageUrl" alt="" />
    </RouterLink>
    <div class="catalog-work-info">
      <h3><RouterLink class="catalog-work-title" :to="detailPath">{{ work.name }}</RouterLink></h3>
      <p v-if="work.aliasNames.length" class="catalog-work-alias">{{ work.aliasNames.join(' · ') }}</p>
      <p class="catalog-work-meta">
        <time v-if="date" :datetime="date">{{ date }}</time>
        <span v-else>日期未知</span>
        <span v-if="type">{{ type.name }}</span>
        <span v-if="work.adaptationType">{{ work.adaptationType.name }}</span>
        <span v-if="work.region">{{ work.region.name }}</span>
        <span class="catalog-work-status" :class="{ 'is-ongoing': work.status === 2 }">{{ statusLabel }}</span>
      </p>
      <p v-if="credits" class="catalog-work-credits">{{ credits }}</p>
      <ul v-if="work.tags.length" class="catalog-work-tags" aria-label="作品标签">
        <li v-for="tag in work.tags" :key="tag.id">{{ tag.name }}</li>
      </ul>
    </div>
    <div class="catalog-work-engage">
      <p class="catalog-work-community" :class="{ 'is-empty': work.average === null }">
        <CatalogIcon name="star" />
        <span>{{ communityText }}</span>
      </p>
      <button class="catalog-work-collect" type="button" :aria-label="collectLabel" @click="emit('edit', work)">
        <CatalogIcon name="heart" />
        <span>{{ collectText }}</span>
      </button>
      <p v-if="work.myStatus && work.myRating !== null" class="catalog-work-rating">我的评分 {{ ratingText }}</p>
    </div>
  </article>
</template>
