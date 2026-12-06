<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave, RouterLink } from 'vue-router'
import type { ProfileAvatarAction } from '@/api/profile'
import AvatarCropDialog from '@/components/AvatarCropDialog.vue'
import CatalogIcon from '@/components/CatalogIcon.vue'
import ProfilePrivacySettings from '@/components/ProfilePrivacySettings.vue'
import PublicAvatar from '@/components/PublicAvatar.vue'
import { usePublicProfile } from '@/stores/profile'
import { usePublicSession } from '@/stores/session'
import '@/assets/profile.css'

const emit = defineEmits<{ 'request-login': [] }>()
const session = usePublicSession()
const account = usePublicProfile()
const nickname = ref('')
const bio = ref('')
const avatar = ref<ProfileAvatarAction>({ kind: 'KEEP' })
const preview = ref('')
const message = ref('')
const saveError = ref('')
const photoError = ref('')
const copyStatus = ref('')
const choosing = ref(false)
const crop = ref<InstanceType<typeof AvatarCropDialog>>()
const fileInput = ref<HTMLInputElement>()
const chooseButton = ref<HTMLButtonElement>()
const accountId = ref<HTMLInputElement>()
const leaveDialog = ref<HTMLDialogElement>()
const heading = ref<HTMLElement>()
let leaveDecision: Promise<boolean> | undefined

const nicknameValue = computed(() => nickname.value.trim())
// 简介空白时清空，有内容时只统一换行表示，保留其余原文。
const lineBreaks = (value: string) => value.replace(/\r\n?/g, '\n')
const bioValue = computed(() => bio.value.trim() ? lineBreaks(bio.value) : '')
const nicknameCount = computed(() => Array.from(nicknameValue.value).length)
const bioCount = computed(() => Array.from(lineBreaks(bio.value)).length)
const nicknameInvalid = computed(() => nicknameCount.value > 20)
const bioInvalid = computed(() => bioCount.value > 160)
const dirty = computed(() => Boolean(account.profile && (
  nicknameValue.value !== (account.profile.nickname ?? '') ||
  bioValue.value !== lineBreaks(account.profile.bio ?? '') ||
  avatar.value.kind !== 'KEEP'
)))
const needsLeaveWarning = computed(() => dirty.value || choosing.value || account.saving)
const avatarUrl = computed(() => avatar.value.kind === 'KEEP' ? account.profile?.avatarUrl : preview.value)
const displayName = computed(() => nicknameValue.value || account.profile?.username || '')

function setAvatar(action: ProfileAvatarAction) {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = action.kind === 'REPLACE' ? URL.createObjectURL(action.file) : ''
  avatar.value = action
}

watch(() => account.profile, (value) => {
  nickname.value = value?.nickname ?? ''
  bio.value = lineBreaks(value?.bio ?? '')
  setAvatar({ kind: 'KEEP' })
  photoError.value = ''
  copyStatus.value = ''
  if (!value) {
    choosing.value = false
    message.value = ''
    saveError.value = ''
  }
}, { immediate: true })

function onBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}

// 站内离开使用原生对话框，关页与刷新交由浏览器确认。
watch(needsLeaveWarning, (active) => {
  if (active) window.addEventListener('beforeunload', onBeforeUnload)
  else window.removeEventListener('beforeunload', onBeforeUnload)
})

onBeforeRouteLeave(() => {
  if (account.saving) return false
  if (!needsLeaveWarning.value) return true
  if (!leaveDecision) {
    const modal = leaveDialog.value
    if (!modal) return false
    modal.returnValue = 'keep'
    leaveDecision = new Promise<boolean>((resolve) => {
      modal.addEventListener('close', () => {
        leaveDecision = undefined
        resolve(modal.returnValue === 'discard')
      }, { once: true })
      modal.showModal()
    })
  }
  return leaveDecision
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  if (preview.value) URL.revokeObjectURL(preview.value)
})

// 从头像菜单进入时，将键盘焦点交给新页面的标题。
void nextTick(() => heading.value?.focus({ preventScroll: true }))

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || choosing.value || account.saving) return
  photoError.value = ''
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    photoError.value = '请选择不超过 8 MiB 的 JPG、PNG 或 WebP 图片。'
    return
  }
  const current = session.session
  choosing.value = true
  try {
    const cropped = await crop.value?.choose(file)
    if (cropped && current === session.session) {
      setAvatar({ kind: 'REPLACE', file: cropped })
      message.value = ''
    }
  } catch {
    if (current === session.session) photoError.value = '无法读取这张图片，请重新选择。'
  } finally {
    if (current === session.session) {
      choosing.value = false
      await nextTick()
      chooseButton.value?.focus()
    }
  }
}

function restoreAvatar() {
  setAvatar({ kind: account.profile?.avatarUrl ? 'RESET' : 'KEEP' })
  photoError.value = ''
  message.value = ''
  chooseButton.value?.focus()
}

async function copyId() {
  const username = account.profile?.username
  if (!username) return
  try {
    await navigator.clipboard.writeText(username)
    copyStatus.value = '已复制账号编号。'
  } catch {
    accountId.value?.focus()
    accountId.value?.select()
    copyStatus.value = '请手动复制选中的编号。'
  }
}

async function submit() {
  if (!dirty.value || account.saving || choosing.value || nicknameInvalid.value || bioInvalid.value) return
  message.value = ''
  saveError.value = ''
  try {
    const result = await account.save({ nickname: nicknameValue.value, bio: bioValue.value, avatar: avatar.value })
    if (result) message.value = '资料已保存。'
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : '资料保存失败，请稍后重试。'
  }
}
</script>

<template>
  <section class="profile-page" aria-labelledby="profile-title">
    <nav class="profile-nav" aria-label="返回目录">
      <RouterLink :to="{ name: 'anime' }"><CatalogIcon name="back" />作品目录</RouterLink>
    </nav>
    <header class="profile-title">
      <h1 id="profile-title" ref="heading" tabindex="-1">编辑资料</h1>
    </header>

    <div class="profile-layout" :class="{ 'profile-layout-signed-in': session.signedIn }">
      <div class="profile-main">
        <div v-if="!session.signedIn" class="profile-panel profile-state">
          <h2>{{ account.expired ? '登录已失效' : '请登录后编辑资料' }}</h2>
          <p class="profile-muted">{{ account.expired ? '重新登录后可继续编辑你的资料。' : '登录后可查看和修改自己的资料。' }}</p>
          <button class="profile-button profile-primary" type="button" @click="emit('request-login')">登录</button>
        </div>
        <div v-else-if="account.loading" class="profile-panel profile-state" role="status">正在读取资料…</div>
        <div v-else-if="account.loadError" class="profile-panel profile-state">
          <p class="profile-error" role="alert">{{ account.loadError }}</p>
          <button class="profile-button" type="button" @click="account.refresh">重试</button>
        </div>
        <form v-else-if="account.profile" class="profile-form" novalidate @submit.prevent="submit">
          <section class="profile-panel profile-editor" aria-labelledby="profile-public-title">
            <header class="profile-panel-head"><h2 id="profile-public-title">公开资料</h2></header>
            <fieldset :disabled="account.saving" aria-label="编辑公开资料">
              <div class="profile-photo-area">
                <div class="profile-photo" role="img" aria-label="头像预览">
                  <PublicAvatar :url="avatarUrl" />
                </div>
                <div class="profile-photo-options">
                  <p class="profile-label">头像预览</p>
                  <p class="profile-preview-name">{{ displayName }}</p>
                  <div class="profile-photo-buttons">
                    <button ref="chooseButton" class="profile-button" type="button" :disabled="choosing" @click="fileInput?.click()">
                      <CatalogIcon name="upload" />选择图片
                    </button>
                    <button class="profile-button" type="button" :disabled="!avatarUrl || choosing" @click="restoreAvatar">恢复默认</button>
                  </div>
                  <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" aria-label="选择头像文件" hidden @change="onFileChange">
                  <p class="profile-note">JPG、PNG 或 WebP，原图最大 8 MiB。</p>
                </div>
                <p v-if="avatar.kind !== 'KEEP'" class="profile-note profile-photo-feedback" role="status">
                  {{ avatar.kind === 'RESET' ? '已预览默认头像，保存后生效。' : '已更新头像预览，保存后生效。' }}
                </p>
                <p v-if="photoError" class="profile-error profile-photo-feedback" role="alert">{{ photoError }}</p>
              </div>
              <div class="profile-field">
                <div class="profile-field-head">
                  <label for="profile-nickname">昵称</label>
                  <output id="profile-nickname-count" for="profile-nickname" :class="{ 'profile-error': nicknameInvalid }">{{ nicknameCount }} / 20</output>
                </div>
                <input id="profile-nickname" v-model="nickname" class="profile-input" type="text" autocomplete="off"
                  placeholder="留空时显示账号编号" :aria-invalid="nicknameInvalid"
                  :aria-describedby="nicknameInvalid ? 'profile-nickname-count profile-nickname-error' : 'profile-nickname-count'">
                <p v-if="nicknameInvalid" id="profile-nickname-error" class="profile-error">昵称最多 20 个字符。</p>
              </div>
              <div class="profile-field">
                <div class="profile-field-head">
                  <label for="profile-bio">个人简介</label>
                  <output id="profile-bio-count" for="profile-bio" :class="{ 'profile-error': bioInvalid }">{{ bioCount }} / 160</output>
                </div>
                <textarea id="profile-bio" v-model="bio" class="profile-input" rows="4" placeholder="可留空，支持换行"
                  :aria-invalid="bioInvalid" :aria-describedby="bioInvalid ? 'profile-bio-count profile-bio-error' : 'profile-bio-count'"></textarea>
                <p v-if="bioInvalid" id="profile-bio-error" class="profile-error">个人简介最多 160 个字符。</p>
              </div>
            </fieldset>
            <div class="profile-actions profile-editor-actions">
              <p v-if="saveError" class="profile-action-message profile-error" role="alert">{{ saveError }}</p>
              <p v-else-if="message" class="profile-action-message" role="status">{{ message }}</p>
              <RouterLink class="profile-button" :to="{ name: 'anime' }" :aria-disabled="account.saving || undefined">取消</RouterLink>
              <button class="profile-button profile-primary" type="submit" :disabled="!dirty || account.saving || choosing || nicknameInvalid || bioInvalid">
                {{ account.saving ? '保存中…' : '保存资料' }}
              </button>
            </div>
          </section>
          <AvatarCropDialog ref="crop" />
        </form>
      </div>

      <aside v-if="session.signedIn" class="profile-sidebar" aria-label="账号与隐私">
        <section v-if="account.profile" class="profile-panel profile-identity" aria-labelledby="profile-identity-title">
          <header class="profile-panel-head">
            <h2 id="profile-identity-title">账号信息</h2>
            <p class="profile-note">仅本人可见，此处不可修改。</p>
          </header>
          <dl>
            <div class="profile-row">
              <dt id="profile-username-label">账号编号</dt>
              <dd class="profile-identity-line">
                <input ref="accountId" class="profile-account-id" :value="account.profile.username" aria-labelledby="profile-username-label" readonly>
                <button class="profile-button profile-copy" type="button" @click="copyId"><CatalogIcon name="copy" />复制</button>
                <span class="profile-note" role="status">{{ copyStatus }}</span>
              </dd>
            </div>
            <div class="profile-row">
              <dt>邮箱</dt>
              <dd class="profile-identity-line">
                <span>{{ account.profile.maskedEmail ?? '未绑定' }}</span>
                <span v-if="account.profile.maskedEmail" class="profile-badge" :class="{ 'is-verified': account.profile.emailVerified }">{{ account.profile.emailVerified ? '已验证' : '未验证' }}</span>
              </dd>
            </div>
          </dl>
        </section>
        <ProfilePrivacySettings />
      </aside>
    </div>

    <dialog ref="leaveDialog" class="login-dialog profile-dialog" aria-labelledby="profile-leave-title">
      <h2 id="profile-leave-title">放弃未保存的修改？</h2>
      <p class="profile-muted">本次修改还未保存。</p>
      <form method="dialog" class="profile-actions">
        <button class="profile-button" value="keep" autofocus>继续编辑</button>
        <button class="profile-button profile-primary" value="discard">放弃修改</button>
      </form>
    </dialog>
  </section>
</template>
