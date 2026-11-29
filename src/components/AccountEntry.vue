<script setup lang="ts">
// 页头账号入口：未登录时打开同一个登录弹窗，已登录时展开用户名与退出菜单。
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import CatalogIcon from '@/components/CatalogIcon.vue'
import { usePublicSession } from '@/stores/session'

const emit = defineEmits<{ login: [] }>()

const session = usePublicSession()
const expanded = ref(false)
const button = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()

const username = computed(() => session.user?.username ?? '')
// 头像使用用户名首字，未登录时退回普通线性图标。
const initial = computed(() => username.value.trim().slice(0, 1).toUpperCase())

async function toggle() {
  // 先让入口获得焦点，登录弹窗关闭时才能把焦点原样还回来。
  button.value?.focus()
  if (!session.signedIn) {
    emit('login')
    return
  }
  if (expanded.value) {
    closeMenu(true)
    return
  }
  expanded.value = true
  await nextTick()
  menu.value?.querySelector('button')?.focus()
}

function closeMenu(restoreFocus = false) {
  if (!expanded.value) return
  expanded.value = false
  if (restoreFocus) button.value?.focus()
}

// 点击菜单外收起菜单；Escape 收起后把焦点交回账号按钮。
function onPointerDown(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Node)) return
  if (menu.value?.contains(target) || button.value?.contains(target)) return
  closeMenu()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  closeMenu(true)
}

function signOut() {
  session.signOut()
  closeMenu(true)
}

watch(expanded, (open) => {
  if (open) {
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeydown)
    return
  }
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeydown)
})

// 退出或令牌到期后，已展开的菜单不再适用。
watch(() => session.signedIn, (signedIn) => {
  if (!signedIn) closeMenu()
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="account">
    <button
      ref="button"
      class="account-avatar"
      :class="{ 'is-signed-in': session.signedIn }"
      type="button"
      :aria-label="session.signedIn ? `账号菜单，${username}` : '登录公开资料库'"
      :aria-haspopup="session.signedIn ? 'menu' : undefined"
      :aria-expanded="session.signedIn ? expanded : undefined"
      @click="toggle"
    >
      <span v-if="session.signedIn" aria-hidden="true">{{ initial }}</span>
      <CatalogIcon v-else name="user" />
    </button>
    <div v-if="expanded" ref="menu" class="account-menu" role="menu" aria-label="账号菜单">
      <p class="account-name">{{ username }}</p>
      <button class="account-signout" type="button" role="menuitem" @click="signOut">退出登录</button>
    </div>
  </div>
</template>
