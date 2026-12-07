<script setup lang="ts">
// 页头账号入口：未登录时打开同一个登录弹窗，已登录时展开用户名与退出菜单。
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import CatalogIcon from '@/components/CatalogIcon.vue'
import PublicAvatar from '@/components/PublicAvatar.vue'
import { usePublicProfile } from '@/stores/profile'
import { usePublicSession } from '@/stores/session'

const emit = defineEmits<{ login: [] }>()

const session = usePublicSession()
const profile = usePublicProfile()
const route = useRoute()
const router = useRouter()
const expanded = ref(false)
const button = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()

async function toggle(event: MouseEvent) {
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
  // 键盘打开时聚焦首项，鼠标或触屏展开时焦点留在头像上。
  if (event.detail === 0) {
    await nextTick()
    menu.value?.querySelector('button')?.focus()
  }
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
  if (event.key === 'Escape') {
    event.preventDefault()
    closeMenu(true)
    return
  }
  // 使用方向键在各项菜单操作之间移动焦点。
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const items = Array.from(menu.value?.querySelectorAll('button') ?? [])
  const current = items.findIndex((item) => item === document.activeElement)
  if (current < 0 && document.activeElement !== button.value) return
  const direction = event.key === 'ArrowDown' ? 1 : -1
  const next = current < 0
    ? items.at(direction === 1 ? 0 : -1)
    : items[(current + direction + items.length) % items.length]
  if (!next) return
  event.preventDefault()
  next.focus()
}

function editProfile() {
  closeMenu(true)
  void router.push({ name: 'edit-profile' })
}

// 从账号菜单进入本人主页，地址固定为当前会话的账号 ID。
function openHome() {
  const id = session.user?.id
  closeMenu(true)
  if (id) void router.push({ name: 'user-profile', params: { userId: String(id) } })
}

async function signOut() {
  closeMenu(true)
  // 编辑页先走离开确认，继续编辑时保留当前登录状态。
  if (route.name === 'edit-profile' && await router.push({ name: 'anime' })) return
  session.signOut()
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
      :aria-label="session.signedIn ? `账号菜单，${profile.displayName}` : '登录公开资料库'"
      :aria-haspopup="session.signedIn ? 'menu' : undefined"
      :aria-expanded="session.signedIn ? expanded : undefined"
      @click="toggle"
    >
      <PublicAvatar v-if="session.signedIn" :url="profile.profile?.avatarUrl" />
      <CatalogIcon v-else name="user" />
    </button>
    <div v-if="expanded" ref="menu" class="account-menu" role="menu" aria-label="账号菜单">
      <div class="account-menu-identity" aria-hidden="true">
        <PublicAvatar :url="profile.profile?.avatarUrl" />
        <p class="account-name" :title="profile.displayName">{{ profile.displayName }}</p>
      </div>
      <div class="account-menu-actions" role="none">
        <button class="account-home" type="button" role="menuitem" @click="openHome">
          <CatalogIcon name="user" />
          <span>个人主页</span>
        </button>
        <button class="account-edit" type="button" role="menuitem" @click="editProfile">
          <CatalogIcon name="pen" />
          <span>编辑资料</span>
        </button>
        <div class="account-menu-footer" role="none">
          <button class="account-signout" type="button" role="menuitem" @click="signOut">
            <CatalogIcon name="sign-out" />
            <span>退出登录</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
