<script setup lang="ts">
import { ref, watch } from 'vue'
import defaultAvatar from '@/assets/default-avatar.svg?no-inline'

const props = defineProps<{ url?: string | null }>()
const failed = ref(false)

// 未设置头像或自定义图片失效时，页头和资料预览共用本地图标。
watch(() => props.url, () => { failed.value = false })
</script>

<template>
  <span class="public-avatar" aria-hidden="true">
    <img v-if="url && !failed" :src="url" alt="" referrerpolicy="no-referrer" @error="failed = true">
    <img v-else :src="defaultAvatar" alt="">
  </span>
</template>
