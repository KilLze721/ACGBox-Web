<script setup lang="ts">
// 沿用原型的线性图标，交互名称由按钮或链接提供。
type Icon = 'left' | 'right' | 'down' | 'back' | 'copy' | 'external' | 'close'
defineProps<{ name: Icon }>()
const paths: Record<Icon, string> = {
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  back: 'M19 12H5m7 7-7-7 7-7',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  external: 'M13 5h6v6m0-6-8 8m-2-8H5v14h14v-4',
  close: 'm6 6 12 12M18 6 6 18',
}
</script>

<template>
  <svg class="catalog-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
