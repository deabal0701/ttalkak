<script setup>
// 결제 모달 (디자인시스템 §8.5 lg · §8.4 결제 문구).
// 규칙 셋: ① 결제 진행 중 백드롭 닫기 금지 ② 금액·주기 확인을 반드시 거친다
// ③ 표시 금액은 서버가 준 값만 쓴다(화면에서 계산하지 않는다 — 설계서 §11.1).
import { ref, computed, watch } from 'vue';
import { RouterLink } from 'vue-router';
import Modal from '@/components/ui/Modal.vue';
import Button from '@/components/ui/Button.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { useBillingStore } from '@/stores/billing.js';
import { ApiError } from '@/api/client.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  planCode: { type: String, default: 'pro_monthly' },
  /** 'subscribe' 신규 구독 | 'change' 플랜 전환 | 'credits' 크레딧 팩 */
  intent: { type: String, default: 'subscribe' },
});
const emit = defineEmits(['update:open', 'done']);

const billing = useBillingStore();

const step = ref('confirm'); // confirm | processing | done
const error = ref('');
const result = ref(null);

const plan = computed(() => billing.planOf(props.planCode));
const isYearly = computed(() => props.planCode === 'pro_yearly');
const pack = computed(() => billing.creditPack);

const title = computed(() => {
  if (step.value === 'done') return '결제가 완료됐어요';
  if (props.intent === 'credits') return '크레딧 팩 구매';
  return props.intent === 'change' ? '요금제 변경' : 'Pro 구독 시작';
});

const amount = computed(() =>
  props.intent === 'credits' ? (pack.value?.price ?? 0) : (plan.value?.price ?? 0)
);
const cycleLabel = computed(() => {
  if (props.intent === 'credits') return '1회 결제';
  return isYearly.value ? '연 1회 결제' : '매월 결제';
});

const won = (value) => `${Number(value ?? 0).toLocaleString('ko-KR')}원`;

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    step.value = 'confirm';
    error.value = '';
    result.value = null;
    // 요금제 페이지 밖(에디터 등)에서 열리면 금액 정보가 아직 없다 — 여기서 채운다
    if (!billing.config?.customerKey) await billing.load().catch(() => {});
  }
);

async function submit() {
  step.value = 'processing';
  error.value = '';
  try {
    if (!billing.hasCard) await billing.registerCard();

    if (props.intent === 'credits') result.value = await billing.purchaseCredits();
    else if (props.intent === 'change') result.value = await billing.changePlan(props.planCode);
    else result.value = await billing.subscribe(props.planCode);

    step.value = 'done';
    emit('done', result.value);
  } catch (err) {
    step.value = 'confirm';
    error.value =
      err instanceof ApiError ? err.message : '결제에 실패했어요. 잠시 후 다시 시도해 주세요.';
  }
}

function close() {
  if (step.value === 'processing') return; // 결제 중에는 닫지 않는다
  emit('update:open', false);
}
</script>

<template>
  <Modal
    :open="open"
    :title="title"
    size="lg"
    :close-on-backdrop="step !== 'processing'"
    :closable="step !== 'processing'"
    @update:open="!$event && close()"
  >
    <!-- 진행 중: 위젯 로드 자리 (§8.5 "위젯 로드 전 스켈레톤") -->
    <div v-if="step === 'processing'" class="flex flex-col gap-4 py-4">
      <p class="text-sm text-muted-foreground">
        결제를 처리하고 있어요. 창을 닫지 말고 잠시만 기다려 주세요.
      </p>
      <Skeleton class="h-28 w-full" />
      <Skeleton class="h-10 w-1/2" />
    </div>

    <!-- 완료 -->
    <div v-else-if="step === 'done'" class="flex flex-col gap-4 py-2">
      <p class="text-base text-foreground">
        <template v-if="intent === 'credits'">
          크레딧 {{ result?.credits?.toLocaleString('ko-KR') }}개가 지급됐어요.
        </template>
        <template v-else-if="result?.scheduled">
          다음 결제일부터 월간 요금제로 전환돼요. 그때까지는 지금 플랜을 그대로 쓸 수 있어요.
        </template>
        <template v-else> Pro 기능이 바로 켜졌어요. 이제 제한 없이 만들어 보세요. </template>
      </p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-md bg-muted p-4 text-sm">
        <dt class="text-muted-foreground">결제 금액</dt>
        <dd class="text-foreground tabular-nums">{{ won(result?.charged ?? result?.amount ?? amount) }}</dd>
        <template v-if="result?.currentPeriodEnd">
          <dt class="text-muted-foreground">다음 결제일</dt>
          <dd class="text-foreground tabular-nums">
            {{ new Date(result.currentPeriodEnd).toLocaleDateString('ko-KR') }}
          </dd>
        </template>
      </dl>
      <a
        v-if="result?.receiptUrl"
        :href="result.receiptUrl"
        target="_blank"
        rel="noopener"
        class="text-sm text-primary underline underline-offset-2"
      >
        영수증 보기
      </a>
    </div>

    <!-- 확인 (§8.4 — 결제 전 금액·주기 확인 필수) -->
    <div v-else class="flex flex-col gap-5">
      <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 rounded-md border border-border p-4">
        <dt class="text-sm text-muted-foreground">상품</dt>
        <dd class="text-sm font-medium text-foreground">
          {{ intent === 'credits' ? `크레딧 ${pack?.credits}개` : `Pro ${isYearly ? '연간' : '월간'}` }}
        </dd>

        <dt class="text-sm text-muted-foreground">결제 금액</dt>
        <dd class="text-xl font-semibold text-foreground tabular-nums">{{ won(amount) }}</dd>

        <dt class="text-sm text-muted-foreground">결제 주기</dt>
        <dd class="text-sm text-foreground">{{ cycleLabel }}</dd>

        <template v-if="intent !== 'credits'">
          <dt class="text-sm text-muted-foreground">제공</dt>
          <dd class="text-sm text-foreground tabular-nums">
            매월 {{ plan?.monthlyCredits?.toLocaleString('ko-KR') }}크레딧
          </dd>
        </template>

        <dt class="text-sm text-muted-foreground">결제 수단</dt>
        <dd class="text-sm text-foreground">
          {{ billing.hasCard ? billing.card.summary : '이 단계에서 카드를 등록해요' }}
        </dd>
      </dl>

      <ul class="flex flex-col gap-1.5 text-xs text-muted-foreground">
        <li v-if="intent === 'credits'">· 구매한 크레딧은 6개월간 사용할 수 있어요.</li>
        <li v-else-if="isYearly">· 1년치를 한 번에 결제하고, 매년 같은 날 자동 갱신돼요.</li>
        <li v-else>· 매월 같은 날 자동 갱신되며, 언제든 해지할 수 있어요.</li>
        <li>· 결제 후 7일 이내이고 지급 크레딧을 쓰지 않았다면 전액 환불돼요.</li>
        <li>· 카드 정보는 토스페이먼츠가 보관하며 딸깍 슬라이드 서버에는 저장되지 않아요.</li>
      </ul>

      <p v-if="error" class="text-sm text-danger-text">{{ error }}</p>
    </div>

    <template #footer>
      <template v-if="step === 'done'">
        <RouterLink to="/dashboard">
          <Button @click="close">문서함으로</Button>
        </RouterLink>
      </template>
      <template v-else-if="step === 'processing'">
        <Button variant="ghost" disabled>처리 중…</Button>
      </template>
      <template v-else>
        <Button variant="ghost" @click="close">취소</Button>
        <Button :loading="billing.working" @click="submit">
          {{ won(amount) }} 결제하기
        </Button>
      </template>
    </template>
  </Modal>
</template>
