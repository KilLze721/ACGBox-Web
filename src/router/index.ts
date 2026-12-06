import { createRouter, createWebHistory } from 'vue-router'
import CatalogView from '@/views/CatalogView.vue'

// 目录使用可直接访问的历史路由，根路径统一进入动画目录。
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  // 前进后退恢复原滚动位置，目录内更新查询时保留当前筛选面板位置。
  scrollBehavior: (to, from, saved) => saved ?? (to.path !== from.path ? { top: 0 } : undefined),
  routes: [
    { path: '/', redirect: { name: 'anime' } },
    {
      path: '/anime',
      name: 'anime',
      component: CatalogView,
      props: { kind: 'anime' },
      meta: { title: '动画查询' },
    },
    {
      path: '/book',
      name: 'book',
      component: CatalogView,
      props: { kind: 'book' },
      meta: { title: '书籍查询' },
    },
    // 两类作品共用详情页，路由类别和作品 ID 决定公开接口。
    {
      path: '/settings/profile',
      name: 'edit-profile',
      component: () => import('@/views/EditProfileView.vue'),
      meta: { title: '编辑资料' },
    },
    {
      path: '/:kind(anime|book)/:id',
      name: 'work-detail',
      component: () => import('@/views/WorkDetailView.vue'),
      meta: { title: '作品详情' },
    },
    // 用户主页按账号 ID 直达，本人与访客共用同一个地址。
    {
      path: '/users/:userId(\\d+)',
      name: 'user-profile',
      component: () => import('@/views/UserProfileView.vue'),
      meta: { title: '个人主页' },
    },
  ],
})

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · ACGBox` : 'ACGBox'
})

export default router
