import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { getProfile, saveProfile } from '@/api/profile'
import type { ProfileDraft, PublicProfile } from '@/api/profile'
import { WebAuthError } from '@/api/session'
import { usePublicSession } from '@/stores/session'

export const usePublicProfile = defineStore('publicProfile', () => {
  const session = usePublicSession()
  const profile = ref<PublicProfile>()
  const loading = ref(false)
  const saving = ref(false)
  const expired = ref(false)
  const loadError = ref('')
  const displayName = computed(() => profile.value?.nickname || session.user?.username || '')
  let loadRequest: AbortController | undefined
  let saveRequest: AbortController | undefined

  function expire(error: unknown) {
    if (!(error instanceof WebAuthError) || error.code !== 401) return false
    expired.value = true
    session.signOut()
    return true
  }

  async function refresh() {
    const current = session.session
    if (!current || loading.value || saving.value) return
    const request = new AbortController()
    loadRequest = request
    loading.value = true
    loadError.value = ''
    try {
      const result = await getProfile(current.token, request.signal)
      if (!request.signal.aborted) profile.value = result
    } catch (error) {
      if (!request.signal.aborted && !expire(error)) {
        loadError.value = error instanceof Error ? error.message : '资料读取失败，请稍后重试。'
      }
    } finally {
      if (loadRequest === request) {
        loadRequest = undefined
        loading.value = false
      }
    }
  }

  async function save(draft: ProfileDraft) {
    const current = session.session
    if (!current || !profile.value || saving.value || loading.value) return
    const request = new AbortController()
    saveRequest = request
    saving.value = true
    try {
      const result = await saveProfile(current.token, draft, request.signal)
      if (request.signal.aborted) return
      profile.value = result
      return result
    } catch (error) {
      if (!request.signal.aborted && !expire(error)) throw error
    } finally {
      if (saveRequest === request) {
        saveRequest = undefined
        saving.value = false
      }
    }
  }

  // 同步切断上一会话的资料与请求，刷新页面和重新登录都重新读取。
  watch(() => session.session, (current) => {
    loadRequest?.abort()
    saveRequest?.abort()
    loadRequest = undefined
    saveRequest = undefined
    profile.value = undefined
    loading.value = false
    saving.value = false
    loadError.value = ''
    if (current) {
      expired.value = false
      void refresh()
    }
  }, { immediate: true, flush: 'sync' })

  return { profile, displayName, loading, saving, expired, loadError, refresh, save, expire }
})
