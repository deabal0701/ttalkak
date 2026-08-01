import { defineStore } from 'pinia';
import { api, ApiError } from '@/api/client.js';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    me: null, // { user, plan, subscriptionStatus, credits }
    loaded: false, // 최초 조회 여부 (라우터 가드가 사용)
  }),
  getters: {
    user: (s) => s.me?.user ?? null,
    credits: (s) => s.me?.credits ?? 0,
    plan: (s) => s.me?.plan ?? 'free',
    isLoggedIn: (s) => Boolean(s.me?.user),
    // 구독 중이면 크레딧 팩을 살 수 있다 (해지 예약·결제 실패 상태 포함 — 설계서 §11.4)
    isSubscribed: (s) => ['active', 'past_due', 'canceled'].includes(s.me?.subscriptionStatus),
  },
  actions: {
    async loadMe() {
      try {
        this.me = await api('/api/me');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) this.me = null;
        else throw err;
      } finally {
        this.loaded = true;
      }
    },
    async requestMagicLink(email) {
      await api('/api/auth/magic-link', { method: 'POST', body: { email } });
    },
    async verifyMagicLink(token) {
      const data = await api('/api/auth/verify', { method: 'POST', body: { token } });
      await this.loadMe();
      return data;
    },
    async logout() {
      await api('/api/auth/logout', { method: 'POST' });
      this.me = null;
    },
  },
});
