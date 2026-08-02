<script setup>
// 요금제 (디자인시스템 §12.5) — 월/연 토글 + Free/Pro 2카드(최대 880) + 크레딧 팩 + 환불 정책.
// 금액은 서버가 준 값만 표시한다 (설계서 §11.1).
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import Accordion from '@/components/ui/Accordion.vue';
import Card from '@/components/ui/Card.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import SegmentedControl from '@/components/ds/SegmentedControl.vue';
import CheckoutModal from '@/components/billing/CheckoutModal.vue';
import { useAuthStore } from '@/stores/auth.js';
import { useBillingStore } from '@/stores/billing.js';
import { useUiStore } from '@/stores/ui.js';

const router = useRouter();
const auth = useAuthStore();
const billing = useBillingStore();
const ui = useUiStore();

const cycle = ref('monthly');
const checkout = ref({ open: false, planCode: 'pro_monthly', intent: 'subscribe' });
const ready = ref(false);

const CYCLE_OPTIONS = [
  { value: 'monthly', label: '월간' },
  { value: 'yearly', label: '연간' },
];

const FREE_FEATURES = [
  '가입 시 120크레딧 (덱 약 3개)',
  '전 템플릿 미리보기',
  'PDF 내보내기 (워터마크 포함)',
  '문서 3개 저장',
];
const PRO_FEATURES = [
  '매월 1,200크레딧 (덱 약 30개)',
  'PPTX·PDF 내보내기 · 워터마크 제거',
  '전체 템플릿 · 문서 무제한 저장',
  'PDF·DOCX·URL 참고자료 변환',
];

// 랜딩에서 이관한 FAQ — 요금·정책 질문이라 이 페이지가 제자리다 (푸터 '자주 묻는 질문'이 #faq로 연결)
const FAQS = [
  { q: '무료로 어디까지 쓸 수 있나요?', a: '가입 시 120크레딧(덱 약 3개 분량)이 제공됩니다. 무료 플랜은 PDF 내보내기와 워터마크가 적용됩니다.' },
  { q: '만든 자료를 PowerPoint에서 편집할 수 있나요?', a: '네. Pro 플랜에서 PPTX로 내보내면 PowerPoint·한쇼에서 그대로 편집할 수 있는 파일이 생성됩니다.' },
  { q: '이미지 저작권은 안전한가요?', a: '슬라이드에 배치되는 이미지·아이콘은 상업적 이용이 허가된 라이선스 자산만 사용하며, 출처를 기록·관리합니다.' },
  { q: '입력한 내용이 AI 학습에 사용되나요?', a: '아니요. 입력 데이터는 AI 학습에 사용되지 않으며, 업로드 문서는 30일 후 자동 파기됩니다.' },
  { q: '결제는 어떤 수단을 지원하나요?', a: '토스페이먼츠를 통해 카드 정기결제와 간편결제를 지원할 예정입니다.' },
  { q: '해지하면 언제까지 쓸 수 있나요?', a: '해지해도 이미 결제한 기간이 끝날 때까지 Pro 혜택이 유지되며, 이후 무료 플랜으로 전환됩니다.' },
];

const proCode = computed(() => (cycle.value === 'yearly' ? 'pro_yearly' : 'pro_monthly'));
const proPlan = computed(() => billing.planOf(proCode.value));
const pack = computed(() => billing.creditPack);

/** 표시가는 월 환산 — 연간은 서버가 features.monthlyEquivalentPrice로 내려준다 */
const proMonthlyPrice = computed(() => {
  const plan = proPlan.value;
  if (!plan) return 0;
  return cycle.value === 'yearly'
    ? (plan.features?.monthlyEquivalentPrice ?? Math.round(plan.price / 12))
    : plan.price;
});

const isCurrentPro = computed(() => auth.plan === proCode.value);
const isOtherPro = computed(() => auth.plan?.startsWith('pro_') && !isCurrentPro.value);

const won = (value) => Number(value ?? 0).toLocaleString('ko-KR');
const day = (value) => new Date(value).toLocaleDateString('ko-KR');

const proCta = computed(() => {
  if (!auth.isLoggedIn) return { label: 'Pro 시작하기', action: 'login' };
  if (isCurrentPro.value) return { label: '현재 플랜', action: 'none' };
  if (isOtherPro.value) {
    return { label: cycle.value === 'yearly' ? '연간으로 전환' : '월간으로 전환', action: 'change' };
  }
  return { label: 'Pro 시작하기', action: 'subscribe' };
});

onMounted(async () => {
  // Pro 카드 CTA가 이 페이지의 primary — GNB CTA는 물러선다 (§12.0 primary 1개 원칙)
  ui.pageOwnsPrimary = true;
  if (!auth.loaded) await auth.loadMe();
  // 비회원은 금액만, 회원은 구독 현황까지 (결제 수단·전환 여부 판단에 필요)
  if (auth.isLoggedIn) await billing.load();
  else await billing.loadPublicPlans();
  ready.value = true;
});

onUnmounted(() => {
  ui.pageOwnsPrimary = false;
});

function onProClick() {
  const { action } = proCta.value;
  if (action === 'none') return;
  if (action === 'login') {
    router.push({ path: '/auth', query: { next: '/pricing' } });
    return;
  }
  checkout.value = { open: true, planCode: proCode.value, intent: action };
}

function onPackClick() {
  if (!auth.isLoggedIn) {
    router.push({ path: '/auth', query: { next: '/pricing' } });
    return;
  }
  checkout.value = { open: true, planCode: proCode.value, intent: 'credits' };
}
</script>

<template>
  <MarketingShell>
    <div class="mx-auto max-w-[880px] px-6 py-20">
      <h1 class="text-center text-3xl font-bold text-foreground">요금제</h1>
      <p class="mt-3 text-center text-base text-muted-foreground">
        무료로 시작하고, 필요할 때 업그레이드하세요.
      </p>

      <!-- 월/연 토글 -->
      <div class="mt-8 flex items-center justify-center gap-3">
        <SegmentedControl v-model="cycle" :options="CYCLE_OPTIONS" />
        <Badge v-if="cycle === 'yearly'" variant="success">2개월 무료</Badge>
      </div>

      <div v-if="!ready" class="mt-12 grid gap-5 md:grid-cols-2">
        <Skeleton class="h-[420px]" />
        <Skeleton class="h-[420px]" />
      </div>

      <div v-else class="mt-12 grid items-start gap-5 md:grid-cols-2">
        <!-- Free -->
        <Card class="p-8">
          <h2 class="text-xl font-semibold text-foreground">Free</h2>
          <p class="mt-3 text-4xl font-bold text-foreground tabular-nums">0원</p>
          <p class="mt-1 text-sm text-muted-foreground">부담 없이 먼저 써 보세요</p>
          <ul class="mt-6 flex flex-col gap-3">
            <li
              v-for="feature in FREE_FEATURES"
              :key="feature"
              class="flex items-start gap-2 text-sm text-muted-foreground"
            >
              <svg
                class="mt-0.5 size-4 shrink-0 text-success"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <path d="m4 10 4 4 8-8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              {{ feature }}
            </li>
          </ul>
          <div class="mt-8">
            <Button
              v-if="auth.isLoggedIn && auth.plan === 'free'"
              variant="secondary"
              class="w-full"
              disabled
            >
              현재 플랜
            </Button>
            <RouterLink v-else-if="!auth.isLoggedIn" to="/auth" class="block">
              <Button variant="secondary" class="w-full">무료로 시작</Button>
            </RouterLink>
          </div>
        </Card>

        <!-- Pro -->
        <Card class="border-2 border-primary p-8">
          <div class="flex items-center justify-between">
            <h2 class="text-xl font-semibold text-foreground">Pro</h2>
            <Badge variant="accent">가장 인기</Badge>
          </div>
          <p class="mt-3 text-4xl font-bold text-foreground tabular-nums">
            월 {{ won(proMonthlyPrice) }}원
          </p>
          <p class="mt-1 text-sm text-muted-foreground tabular-nums">
            <template v-if="cycle === 'yearly'">
              연 {{ won(proPlan?.price) }}원 한 번에 결제 · 2개월 무료
            </template>
            <template v-else>매월 결제 · 언제든 해지 가능</template>
          </p>
          <ul class="mt-6 flex flex-col gap-3">
            <li
              v-for="feature in PRO_FEATURES"
              :key="feature"
              class="flex items-start gap-2 text-sm text-muted-foreground"
            >
              <svg
                class="mt-0.5 size-4 shrink-0 text-success"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <path d="m4 10 4 4 8-8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              {{ feature }}
            </li>
          </ul>
          <Button
            class="mt-8 w-full"
            :disabled="proCta.action === 'none'"
            :loading="billing.working"
            @click="onProClick"
          >
            {{ proCta.label }}
          </Button>
          <p
            v-if="billing.isCanceling"
            class="mt-2 text-center text-xs text-muted-foreground tabular-nums"
          >
            {{ day(billing.subscription.currentPeriodEnd) }}에 해지 예정이에요
          </p>
        </Card>
      </div>

      <!-- 크레딧 팩 -->
      <Card v-if="ready && pack" class="mt-5 flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <div class="flex items-center gap-2">
            <h3 class="text-base font-semibold text-foreground">크레딧 팩</h3>
            <Badge>구독자 전용</Badge>
          </div>
          <p class="mt-1 text-sm text-muted-foreground tabular-nums">
            {{ won(pack.credits) }}크레딧 · {{ won(pack.price) }}원 · 6개월 사용 가능
          </p>
        </div>
        <Button
          variant="secondary"
          :disabled="auth.isLoggedIn && !billing.isSubscribed"
          @click="onPackClick"
        >
          {{
            auth.isLoggedIn && !billing.isSubscribed ? 'Pro 구독 후 구매 가능' : '크레딧 추가 구매'
          }}
        </Button>
      </Card>

      <p class="mt-8 text-center text-xs text-muted-foreground">
        결제는 토스페이먼츠로 안전하게 처리되며, 카드 정보는 딸깍 슬라이드에 저장되지 않습니다.
        결제 후 7일 이내 지급 크레딧 미사용 시 전액 환불됩니다.
      </p>

      <!-- FAQ — 푸터 '자주 묻는 질문' 링크의 목적지 -->
      <section id="faq" class="mt-20 scroll-mt-24">
        <h2 class="text-center text-2xl font-bold text-foreground">자주 묻는 질문</h2>
        <div class="mt-8">
          <Accordion :items="FAQS" />
        </div>
      </section>
    </div>

    <CheckoutModal
      :open="checkout.open"
      :plan-code="checkout.planCode"
      :intent="checkout.intent"
      @update:open="checkout.open = $event"
    />
  </MarketingShell>
</template>
