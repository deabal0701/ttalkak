import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth.js';
import { applyRouteMeta } from '@/lib/meta.js';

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
    // 설정 — 탭은 경로 파라미터(프로필/구독·결제/크레딧 내역)
    { path: '/settings', redirect: '/settings/profile' },
    {
      path: '/settings/:tab(profile|billing|credits)',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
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
    // 운영자 (§12.9) — 서버가 requireAdmin으로 막지만, 화면도 role을 확인해 빈 화면을 피한다
    { path: '/admin', redirect: '/admin/overview' },
    {
      path: '/admin/:tab(overview|users|jobs|templates|assets)',
      name: 'admin',
      component: () => import('@/views/AdminView.vue'),
      meta: { requiresAuth: true, requiresAdmin: true },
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
  // 운영자 화면은 role까지 확인 — 실제 차단은 서버(requireAdmin)가 하고, 여기선 오진입을 막는다
  if (to.meta.requiresAdmin && auth.user?.role !== 'admin') return { path: '/dashboard' };
  return true;
});

// 라우트별 메타·색인 정책 (§4.3 SEO)
router.afterEach((to) => applyRouteMeta(to));
