import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth.js';

// 사이트맵: 설계서 §4.1 — 라우트는 해당 단계에서 추가한다.
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'landing', component: () => import('@/views/LandingView.vue') },
    { path: '/auth', name: 'auth', component: () => import('@/views/AuthView.vue') },
    {
      path: '/auth/verify',
      name: 'auth-verify',
      component: () => import('@/views/AuthVerifyView.vue'),
    },
    { path: '/pricing', name: 'pricing', component: () => import('@/views/PricingView.vue') },
    // 설정 페이지 전체(프로필·크레딧 내역 탭)는 S14 — 그때까지 결제 탭으로 보낸다
    { path: '/settings', redirect: '/settings/billing' },
    {
      path: '/settings/billing',
      name: 'settings-billing',
      component: () => import('@/views/BillingSettingsView.vue'),
      meta: { requiresAuth: true },
    },
    // 토스 카드 등록 콜백 (§11.2) — live 모드에서 successUrl로 지정된다
    {
      path: '/billing/callback',
      name: 'billing-callback',
      component: () => import('@/views/BillingCallbackView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/templates', name: 'templates', component: () => import('@/views/TemplatesView.vue') },
    { path: '/new', name: 'new', component: () => import('@/views/NewView.vue') },
    {
      path: '/deck/:id',
      name: 'deck',
      component: () => import('@/views/EditorView.vue'),
      meta: { requiresAuth: true },
    },
    // 인쇄 전용 (워커 렌더) — 세션 대신 렌더 토큰으로 인증하므로 가드를 걸지 않는다
    { path: '/deck/:id/print', name: 'print', component: () => import('@/views/PrintView.vue') },
    {
      path: '/deck/:id/present',
      name: 'present',
      component: () => import('@/views/PresentView.vue'),
      meta: { requiresAuth: true },
    },
    // 공유 링크 (인증 없음 — 링크 토큰이 곧 권한)
    { path: '/s/:token', name: 'share', component: () => import('@/views/ShareView.vue') },
    {
      path: '/s/:token/present',
      name: 'share-present',
      component: () => import('@/views/PresentView.vue'),
    },
    {
      path: '/dashboard',
      name: 'dashboard',
      component: () => import('@/views/DashboardView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/terms', name: 'terms', component: () => import('@/views/LegalView.vue') },
    { path: '/privacy', name: 'privacy', component: () => import('@/views/LegalView.vue') },
    // 렌더 랩 — 개발 전용, 프로덕션 빌드에서 데드 코드로 제거됨
    ...(import.meta.env.DEV
      ? [{ path: '/dev/lab', name: 'dev-lab', component: () => import('@/views/DevLabView.vue') }]
      : []),
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(to) {
    if (to.hash) return { el: to.hash, behavior: 'smooth' };
    return { top: 0 };
  },
});

// 인증 가드 — 최초 진입 시 /api/me 1회 조회
router.beforeEach(async (to) => {
  if (!to.meta.requiresAuth) return true;
  const auth = useAuthStore();
  if (!auth.loaded) await auth.loadMe();
  if (!auth.isLoggedIn) return { path: '/auth', query: { next: to.fullPath } };
  return true;
});
