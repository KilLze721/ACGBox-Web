<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import type { CatalogKind, CatalogWork } from '@/api/catalog'
import CatalogCover from '@/components/CatalogCover.vue'

const props = defineProps<{ kind: CatalogKind; work: CatalogWork; statusLabel: string }>()
const route = useRoute()
const date = computed(() => props.kind === 'anime' ? props.work.airDate : props.work.publishDate)
const type = computed(() => props.kind === 'anime' ? props.work.broadcastType : props.work.bookType)
const credits = computed(() => [
  ...new Set([
    ...props.work.persons.map(({ personName }) => personName),
    ...props.work.companies.map(({ companyName }) => companyName),
  ]),
].filter(Boolean).join(' · '))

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
  </article>
</template>
