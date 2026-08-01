<script setup>
// 구독 배너 (디자인시스템 §8.3) — past_due 시 상단 고정 Alert(warning 소프트 배경).
// §11.4: 서비스는 유지되고 신규 생성만 막히므로, 문구도 "차단"이 아니라 "결제 수단 확인"을 유도한다.
import { computed, onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { useAuthStore } from '@/stores/auth.js';
import Button from '@/components/ui/Button.vue';

const auth = useAuthStore();

const show = computed(() => auth.me?.subscriptionStatus === 'past_due');

onMounted(() => {
  if (!auth.loaded) auth.loadMe();
});
</script>

<template>
  <div
    v-if="show"
    role="alert"
    class="border-b border-[color-mix(in_oklab,var(--color-warning)_35%,white)] bg-[color-mix(in_oklab,var(--color-warning)_14%,white)]"
  >
    <div class="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-6 py-2.5">
      <p class="text-sm text-warning-text">
        결제가 확인되지 않았어요. 문서는 그대로 보고 내보낼 수 있지만,
        <strong class="font-semibold">새 문서 만들기는 잠시 멈춰 있어요.</strong>
      </p>
      <RouterLink to="/settings/billing" class="shrink-0">
        <Button size="sm" variant="secondary">결제 수단 확인</Button>
      </RouterLink>
    </div>
  </div>
</template>
