<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { requestCollectionVisibility } from '@/api/profile'
import CatalogIcon from '@/components/CatalogIcon.vue'
import { usePublicProfile } from '@/stores/profile'
import { usePublicSession } from '@/stores/session'

const session = usePublicSession()
const account = usePublicProfile()
const collectionPublic = ref<boolean>()
const pendingAction = ref<'load' | 'save'>()
const issue = ref('')
const saved = ref(false)
const choices = [
  { label: '仅自己可见', value: false },
  { label: '所有人可见', value: true },
]
let pending: AbortController | undefined

async function updateVisibility(next?: boolean) {
  const current = session.session
  const saving = next !== undefined
  if (!current || pending || (saving && next === collectionPublic.value)) return

  const request = new AbortController()
  pending = request
  pendingAction.value = saving ? 'save' : 'load'
  issue.value = ''
  saved.value = false
  try {
    const value = await requestCollectionVisibility(current.token, request.signal, next)
    if (!request.signal.aborted) {
      // 选中态仅依赖服务器已保存的值，失败时继续显示原值。
      collectionPublic.value = value
      saved.value = saving
    }
  } catch (error) {
    if (!request.signal.aborted && !account.expire(error)) {
      issue.value = error instanceof Error ? error.message : '隐私设置暂不可用，请稍后重试。'
    }
  } finally {
    if (pending === request) {
      pending = undefined
      pendingAction.value = undefined
    }
  }
}

// 切换会话或退出时清除选中态并取消旧请求，避免显示上一个账号的设置。
watch(() => session.session, (current) => {
  pending?.abort()
  pending = undefined
  pendingAction.value = undefined
  collectionPublic.value = undefined
  issue.value = ''
  saved.value = false
  if (current) void updateVisibility()
}, { immediate: true, flush: 'sync' })

onBeforeUnmount(() => pending?.abort())
</script>

<template>
  <section class="profile-panel profile-privacy" aria-labelledby="profile-privacy-title">
    <header class="profile-panel-head">
      <h2 id="profile-privacy-title">隐私设置</h2>
    </header>
    <div class="profile-row">
      <p id="profile-collection-label" class="profile-label">收藏可见性</p>
      <div>
        <p id="profile-collection-hint" class="profile-note">控制未来个人主页上谁能查看你的收藏列表。</p>
        <div
          v-if="collectionPublic !== undefined"
          class="profile-privacy-options"
          role="group"
          aria-labelledby="profile-collection-label"
          aria-describedby="profile-collection-hint"
        >
          <button
            v-for="choice in choices"
            :key="choice.label"
            class="profile-button profile-privacy-option"
            type="button"
            :aria-pressed="collectionPublic === choice.value"
            :aria-disabled="pendingAction === 'save' || undefined"
            @click="updateVisibility(choice.value)"
          >
            {{ choice.label }}<CatalogIcon v-if="collectionPublic === choice.value" name="check" />
          </button>
        </div>
        <p v-if="pendingAction" class="profile-note" role="status">
          {{ pendingAction === 'load' ? '正在读取隐私设置…' : '正在保存…' }}
        </p>
        <template v-else-if="issue">
          <p class="profile-error" role="alert">{{ issue }}</p>
          <button v-if="collectionPublic === undefined" class="profile-button profile-privacy-option" type="button" @click="updateVisibility()">重试</button>
        </template>
        <p v-else-if="saved" class="profile-note" role="status">隐私设置已保存。</p>
      </div>
    </div>
  </section>
</template>
