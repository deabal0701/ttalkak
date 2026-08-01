import { defineStore } from 'pinia';
import { api } from '@/api/client.js';
import { useAuthStore } from '@/stores/auth.js';

// 결제 상태 (설계서 §11) — 금액·주기는 전부 서버가 준 값만 쓴다. 화면에서 계산하지 않는다.

/** 토스 결제 SDK를 필요한 순간에만 로드한다 (마케팅 페이지 초기 로드를 무겁게 하지 않기 위해) */
let sdkPromise = null;
function loadTossSdk() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js.tosspayments.com/v2/standard';
    script.onload = () => resolve(window.TossPayments);
    script.onerror = () => reject(new Error('결제 모듈을 불러오지 못했습니다'));
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export const useBillingStore = defineStore('billing', {
  state: () => ({
    config: null, // { mode, clientKey, customerKey, plans, creditPack, successUrl }
    subscription: null, // { planCode, status, cancelAtPeriodEnd, currentPeriodEnd, pendingPlanCode }
    card: null, // { summary }
    payments: [],
    loading: false,
    working: false,
  }),
  getters: {
    plans: (s) => s.config?.plans ?? [],
    creditPack: (s) => s.config?.creditPack ?? null,
    planOf: (s) => (code) => s.config?.plans?.find((p) => p.code === code) ?? null,
    isSubscribed: (s) => ['active', 'past_due', 'canceled'].includes(s.subscription?.status),
    isPastDue: (s) => s.subscription?.status === 'past_due',
    isCanceling: (s) => s.subscription?.status === 'canceled',
    hasCard: (s) => Boolean(s.card),
  },
  actions: {
    async load() {
      this.loading = true;
      try {
        const [config, current] = await Promise.all([
          api('/api/billing/config'),
          api('/api/billing/subscription'),
        ]);
        this.config = config;
        this.subscription = current.subscription;
        this.card = current.card;
        this.payments = current.payments;
      } finally {
        this.loading = false;
      }
    },

    /** 비회원도 보는 요금제 페이지용 — 인증 없이 금액만 가져온다 */
    async loadPublicPlans() {
      const data = await api('/api/plans');
      this.config = { ...(this.config ?? {}), plans: data.plans, creditPack: data.creditPack };
    },

    /**
     * 카드 등록 (§11.2). mock 모드는 서버가 authKey를 대신 발급하고,
     * live 모드는 토스 SDK 카드 등록창을 띄운다 — 카드 정보는 우리 서버를 지나지 않는다(§11.7).
     */
    async registerCard() {
      if (this.config?.mode === 'live') {
        const TossPayments = await loadTossSdk();
        const payment = TossPayments(this.config.clientKey).payment({
          customerKey: this.config.customerKey,
        });
        // 카드 등록창 → successUrl로 리다이렉트되며 authKey가 쿼리로 돌아온다
        await payment.requestBillingAuth({
          method: 'CARD',
          successUrl: this.config.successUrl,
          failUrl: this.config.failUrl,
        });
        return null; // 리다이렉트되므로 여기 이후는 실행되지 않는다
      }

      const { authKey } = await api('/api/billing/mock/auth', { method: 'POST', body: {} });
      return this.completeCardRegistration(authKey);
    },

    /** authKey → billingKey 교환. live 모드에서는 콜백 라우트가 호출한다. */
    async completeCardRegistration(authKey) {
      const data = await api('/api/billing/register', { method: 'POST', body: { authKey } });
      this.card = { summary: data.cardSummary };
      return data;
    },

    async subscribe(planCode) {
      this.working = true;
      try {
        const data = await api('/api/billing/subscribe', { method: 'POST', body: { planCode } });
        await this.refreshAll();
        return data;
      } finally {
        this.working = false;
      }
    },

    async changePlan(planCode) {
      this.working = true;
      try {
        const data = await api('/api/billing/change-plan', { method: 'POST', body: { planCode } });
        await this.refreshAll();
        return data;
      } finally {
        this.working = false;
      }
    },

    async cancel() {
      this.working = true;
      try {
        await api('/api/billing/cancel', { method: 'POST', body: {} });
        await this.refreshAll();
      } finally {
        this.working = false;
      }
    },

    async resume() {
      this.working = true;
      try {
        await api('/api/billing/resume', { method: 'POST', body: {} });
        await this.refreshAll();
      } finally {
        this.working = false;
      }
    },

    async purchaseCredits() {
      this.working = true;
      try {
        const data = await api('/api/billing/purchase-credits', { method: 'POST', body: {} });
        await this.refreshAll();
        return data;
      } finally {
        this.working = false;
      }
    },

    /** 결제가 끝나면 플랜·크레딧이 함께 바뀐다 — 두 스토어를 같이 갱신해야 화면이 어긋나지 않는다 */
    async refreshAll() {
      await Promise.all([this.load(), useAuthStore().loadMe()]);
    },
  },
});
