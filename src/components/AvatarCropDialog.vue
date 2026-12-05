<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import CatalogIcon from '@/components/CatalogIcon.vue'

const size = 512
const dialog = ref<HTMLDialogElement>()
const canvas = ref<HTMLCanvasElement>()
const zoom = ref(1)
const x = ref(50)
const y = ref(50)
const exporting = ref(false)
const error = ref('')
let bitmap: ImageBitmap | undefined
let complete: ((file: File | null) => void) | undefined
let generation = 0

// 从原图取正方形区域，预览与导出使用同一个画布。
function draw() {
  const context = canvas.value?.getContext('2d')
  if (!context || !bitmap) return
  const side = Math.min(bitmap.width, bitmap.height) / zoom.value
  const left = (bitmap.width - side) * x.value / 100
  const top = (bitmap.height - side) * y.value / 100
  context.clearRect(0, 0, size, size)
  context.drawImage(bitmap, left, top, side, side, 0, 0, size, size)
}

watch([zoom, x, y], draw)

async function choose(file: File) {
  const current = ++generation
  const image = await createImageBitmap(file)
  if (current !== generation || !dialog.value) {
    image.close()
    return null
  }
  bitmap = image
  zoom.value = 1
  x.value = y.value = 50
  error.value = ''
  draw()
  dialog.value.showModal()
  return new Promise<File | null>((resolve) => { complete = resolve })
}

function finish(file: File | null = null) {
  generation++
  bitmap?.close()
  bitmap = undefined
  exporting.value = false
  dialog.value?.close()
  const resolve = complete
  complete = undefined
  resolve?.(file)
}

function useCrop() {
  if (exporting.value || !canvas.value) return
  exporting.value = true
  const current = generation
  draw()
  // 上传体只包含导出的 512×512 PNG，原图始终留在本机。
  canvas.value.toBlob((blob) => {
    if (current !== generation) return
    if (!blob || blob.size > 2 * 1024 * 1024) {
      error.value = '无法生成 2 MiB 以内的头像，请重新选图。'
      exporting.value = false
      return
    }
    finish(new File([blob], 'avatar.png', { type: 'image/png' }))
  }, 'image/png')
}

onBeforeUnmount(() => finish())
defineExpose({ choose })
</script>

<template>
  <dialog ref="dialog" class="login-dialog profile-dialog" aria-labelledby="profile-crop-title" @cancel.prevent="finish()">
    <header class="profile-dialog-head">
      <h2 id="profile-crop-title">裁剪头像</h2>
      <button class="login-close" type="button" aria-label="关闭裁剪" @click="finish()"><CatalogIcon name="close" /></button>
    </header>
    <p class="profile-muted">方形区域将保存为头像，页面中以圆形显示。</p>
    <canvas ref="canvas" class="profile-crop-canvas" :width="size" :height="size" role="img" aria-label="正方形裁剪预览"></canvas>
    <label class="profile-crop-control">缩放 <input v-model.number="zoom" type="range" min="1" max="3" step="0.05" :disabled="exporting"></label>
    <label class="profile-crop-control">左右位置 <input v-model.number="x" type="range" min="0" max="100" :disabled="exporting"></label>
    <label class="profile-crop-control">上下位置 <input v-model.number="y" type="range" min="0" max="100" :disabled="exporting"></label>
    <p v-if="error" class="profile-error" role="alert">{{ error }}</p>
    <div class="profile-actions">
      <button class="profile-button" type="button" @click="finish()">取消</button>
      <button class="profile-button profile-primary" type="button" :disabled="exporting" @click="useCrop">使用裁剪</button>
    </div>
  </dialog>
</template>
