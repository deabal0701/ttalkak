<script setup>
// 구독·결제 관리 (디자인시스템 §12.8 설정 > 구독·결제).
// S14의 설정 페이지가 이 섹션을 조립한다 — 여기서는 결제 도메인만 책임진다.
import { ref, computed, onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { toast } from 'vue-sonner';
import Card from '@/components/ui/Card.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import CheckoutModal from '@/components/billing/CheckoutModal.vue';
import { useAuthStore } from '@/stores/auth.js';
import { useBillingStore } from '@/stores/billing.js';
import { ApiError } from '@/api/client.js';

const auth = useAuthStore();
const billing = useBillingStore();

const cancelOpen = ref(false);
const checkout = ref({ open: false, planCode: 'pro_monthly', intent: 'subscribe' });

const PLAN_LABEL = {
  free: 'Free',
  pro_monthly: 'Pro 월간',
  pro_yearly: 'Pro 연간',
};

const STATUS = {
  active: { label: '이용 중', variant: 'success' },
  past_due: { label: '결제 실패', variant: 'warning' },
  canceled: { label: '해지 예정', variant: 'secondary' },
};

const sub = computed(() => billing.subscription);
const statusInfo = computed(() => STATUS[sub.value?.status] ?? null);
const won = (v) => `${Number(v ?? 0).toLocaleString('ko-KR')}원`;
const day = (v) => (v ? new Date(v).toLocaleDateString('ko-KR') : '-');

const PAYMENT_STATUS = {
  paid: '완료',
  failed: '실패',
  canceled: '취소·환불',
  partial_refund: '부분 환불',
  ready: '대기',
};

onMounted(() => billing.load());

async function run(action, successMessage) {
  try {
    await action();
    toast(successMessage);
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '요청을 처리하지 못했어요');
  }
}

async function confirmCancel() {
  cancelOpen.value = false;
  await run(() => billing.cancel(), '해지가 예약됐어요. 기간이 끝날 때까지 그대로 쓸 수 있어요.');
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <div v-if="billing.loading" class="flex flex-col gap-3">
      <Skeleton class="h-40" />
      <Skeleton class="h-24" />
    </div>

    <template v-else>
      <!-- 현재 플랜 -->
      <Card class="p-6">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-base font-semibold text-foreground">
                {{ PLAN_LABEL[auth.plan] ?? auth.plan }}
              </h3>
              <Badge v-if="statusInfo" :variant="statusInfo.variant">{{ statusInfo.label }}</Badge>
            </div>
            <p v-if="sub" class="mt-1 text-sm text-muted-foreground tabular-nums">
              <template v-if="billing.isCanceling">
                {{ day(sub.currentPeriodEnd) }}까지 이용할 수 있어요
              </template>
              <template v-else-if="billing.isPastDue">
                결제를 다시 시도하고 있어요. 결제 수단을 확인해 주세요
              </template>
              <template v-else> 다음 결제일 {{ day(sub.currentPeriodEnd) }} </template>
            </p>
            <p v-else class="mt-1 text-sm text-muted-foreground">
              무료 플랜을 쓰고 있어요. 문서 3개까지 저장할 수 있어요.
            </p>
            <p v-if="sub?.pendingPlanCode" class="mt-1 text-sm text-muted-foreground">
              다음 결제일부터 {{ PLAN_LABEL[sub.pendingPlanCode] }}으로 바뀌어요.
            </p>
          </div>

          <div class="flex shrink-0 flex-wrap gap-2">
            <Button
              v-if="billing.isCanceling"
              :loading="billing.working"
              @click="run(() => billing.resume(), '해지 예약을 철회했어요')"
            >
              해지 철회
            </Button>
            <template v-else-if="billing.isSubscribed">
              <Button
                variant="secondary"
                @click="
                  checkout = {
                    open: true,
                    planCode: auth.plan === 'pro_yearly' ? 'pro_monthly' : 'pro_yearly',
                    intent: 'change',
                  }
                "
              >
                {{ auth.plan === 'pro_yearly' ? '월간으로 전환' : '연간으로 전환' }}
              </Button>
              <Button variant="ghost" @click="cancelOpen = true">구독 해지</Button>
            </template>
            <RouterLink v-else to="/pricing">
              <Button>Pro 시작하기</Button>
            </RouterLink>
          </div>
        </div>
      </Card>

      <!-- 결제 수단 -->
      <Card class="flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <h3 class="text-base font-semibold text-foreground">결제 수단</h3>
          <p class="mt-1 text-sm text-muted-foreground">
            {{ billing.card?.summary ?? '등록된 카드가 없어요' }}
          </p>
        </div>
        <Button
          variant="secondary"
          :loading="billing.working"
          @click="run(() => billing.registerCard(), '결제 수단을 등록했어요')"
        >
          {{ billing.hasCard ? '카드 변경' : '카드 등록' }}
        </Button>
      </Card>

      <!-- 크레딧 -->
      <Card class="flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <h3 class="text-base font-semibold text-foreground">크레딧</h3>
          <p class="mt-1 text-sm text-muted-foreground tabular-nums">
            현재 잔액 {{ Number(auth.credits).toLocaleString('ko-KR') }}개
          </p>
        </div>
        <Button
          variant="secondary"
          :disabled="!billing.isSubscribed"
          @click="checkout = { open: true, planCode: auth.plan, intent: 'credits' }"
        >
          {{ billing.isSubscribed ? '크레딧 추가 구매' : 'Pro 구독 후 구매 가능' }}
        </Button>
      </Card>

      <!-- 결제 내역 -->
      <Card v-if="billing.payments.length" class="p-6">
        <h3 class="text-base font-semibold text-foreground">결제 내역</h3>
        <table class="mt-4 w-full text-sm">
          <thead>
            <tr class="border-b border-border text-left text-muted-foreground">
              <th class="pb-2 font-medium">일시</th>
              <th class="pb-2 font-medium">내용</th>
              <th class="pb-2 text-right font-medium">금액</th>
              <th class="pb-2 text-right font-medium">상태</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in billing.payments" :key="p.id" class="border-b border-border last:border-0">
              <td class="py-2 text-muted-foreground tabular-nums">{{ day(p.paidAt ?? p.createdAt) }}</td>
              <td class="py-2 text-foreground">
                {{ p.type === 'credit_pack' ? '크레딧 팩' : '구독' }}
              </td>
              <td class="py-2 text-right text-foreground tabular-nums">{{ won(p.amount) }}</td>
              <td class="py-2 text-right">
                <a
                  v-if="p.receiptUrl && p.status === 'paid'"
                  :href="p.receiptUrl"
                  target="_blank"
                  rel="noopener"
                  class="text-primary underline underline-offset-2"
                >
                  영수증
                </a>
                <span v-else class="text-muted-foreground">{{ PAYMENT_STATUS[p.status] }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </template>

    <!-- 해지 확인 (§8.3 — 복구 불가 성격의 액션은 확인 모달) -->
    <Modal :open="cancelOpen" title="구독을 해지할까요?" size="sm" @update:open="cancelOpen = $event">
      <p class="text-sm text-muted-foreground">
        지금 해지해도 <strong class="text-foreground">{{ day(sub?.currentPeriodEnd) }}</strong
        >까지는 Pro 기능과 남은 크레딧을 그대로 쓸 수 있어요. 기간이 끝나면 무료 플랜으로 바뀌고 남은
        크레딧은 사라져요.
      </p>
      <template #footer>
        <Button variant="ghost" @click="cancelOpen = false">계속 이용하기</Button>
        <Button variant="destructive" :loading="billing.working" @click="confirmCancel">
          해지 예약
        </Button>
      </template>
    </Modal>

    <CheckoutModal
      :open="checkout.open"
      :plan-code="checkout.planCode"
      :intent="checkout.intent"
      @update:open="checkout.open = $event"
    />
  </section>
</template>
