import { createRouter, createWebHistory } from 'vue-router';

// 사이트맵: 설계서 §4.1 — 라우트는 해당 단계에서 추가한다.
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'landing',
      component: () => import('@/views/LandingView.vue'),
    },
  ],
});
