<script setup lang="ts">
// 沿用原型的线性图标，交互名称由按钮或链接提供。
type Icon = 'left' | 'right' | 'down' | 'back' | 'copy' | 'external' | 'close' | 'user' | 'mail' | 'eye' | 'eye-off' | 'pen' | 'upload' | 'check' | 'star' | 'heart' | 'sign-out' | 'like'
defineProps<{ name: Icon }>()
const paths: Record<Icon, string> = {
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  back: 'M19 12H5m7 7-7-7 7-7',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  external: 'M13 5h6v6m0-6-8 8m-2-8H5v14h14v-4',
  close: 'm6 6 12 12M18 6 6 18',
  // 账号入口和登录弹窗复用同一套线性图标，避免用文字字符仿造图标。
  user: 'M12 4.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8M5 20v-1.5a7 7 0 0 1 14 0V20',
  'sign-out': 'M10 4H5v16h5m3-12 4 4-4 4m-4-4h8',
  mail: 'M4 6.5h16v11H4zM4.5 7l7.5 5.5L19.5 7',
  eye: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6ZM12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8',
  'eye-off': 'm3 3 18 18M10 6.2a10.7 10.7 0 0 1 2-.2c6 0 9.5 6 9.5 6a14 14 0 0 1-3 3.3M6.1 8.1A15 15 0 0 0 2.5 12s3.5 6 9.5 6c1.4 0 2.7-.3 3.8-.8',
  pen: 'm15 5 4 4M4 20l1-5L16.5 3.5a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L9 19z',
  upload: 'M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5',
  check: 'm5 12 4.5 4.5L19 7',
  // 收藏与评分沿用详情原型的五角星和心形，选中时用 CSS 填充当前色。
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.9 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z',
  heart: 'M20.8 8.8c0 4-8.8 9.7-8.8 9.7S3.2 12.8 3.2 8.8a4.6 4.6 0 0 1 8.8-2 4.6 4.6 0 0 1 8.8 2Z',
  // 评论点赞使用拇指图标，已赞状态同样由 CSS 填充当前色。
  like: 'M7 10v12M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z',
}
</script>

<template>
  <svg class="catalog-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
