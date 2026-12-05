<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{ name: string; url?: string | null }>()
const failed = ref(false)
const initial = computed(() => Array.from(props.name.trim())[0]?.toUpperCase() || 'A')

// 图片失效统一回退到首字，新头像地址到达时重新加载。
watch(() => props.url, () => { failed.value = false })
</script>

<template>
  <span class="public-avatar" aria-hidden="true">
    <img v-if="url && !failed" :src="url" alt="" referrerpolicy="no-referrer" @error="failed = true">
    <span v-else>{{ initial }}</span>
  </span>
</template>
