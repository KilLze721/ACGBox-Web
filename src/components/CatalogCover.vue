<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ src?: string | null; alt: string; eager?: boolean }>()
const failed = ref(false)

// 目录、详情和系列摘要共用等比封面及图片失败状态。
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <img
    v-if="src && !failed"
    class="catalog-cover"
    :src="src"
    :alt="alt"
    :loading="eager ? 'eager' : 'lazy'"
    @error="failed = true"
  >
  <span v-else class="catalog-cover catalog-cover-empty">
    {{ failed ? '封面加载失败' : '暂无封面' }}
  </span>
</template>
