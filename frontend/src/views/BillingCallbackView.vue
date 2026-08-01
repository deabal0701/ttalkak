<script setup>
// 토스 카드 등록 콜백 (설계서 §11.2) — live 모드에서 카드 등록창이 여기로 리다이렉트한다.
// 쿼리의 authKey를 서버로 넘겨 billingKey로 교환하면 등록이 끝난다.
import { ref, onMounted } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import AppShell from '@/components/shell/AppShell.vue';
import Button from '@/components/ui/Button.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { useBillingStore } from '@/stores/billing.js';
import { ApiError } from '@/api/client.js';

const route = useRoute();
const router = useRouter();
const billing = useBillingStore();

const state = ref('working'); // working | done | error
const message = ref('');

onMounted(async () => {
  const { authKey, fail } = route.query;
  if (fail || !authKey) {
    state.value = 'error';
    message.value = '카드 등록이 취소됐거나 실패했어요. 다시 시도해 주세요.';
    return;
  }
  try {
    await billing.completeCardRegistration(String(authKey));
    state.value = 'done';
    // 등록만 하고 끝나는 흐름이므로 결제 설정으로 돌려보낸다
    setTimeout(() => router.replace('/settings/billing'), 1200);
  } catch (err) {
    state.value = 'error';
    message.value =
      err instanceof ApiError ? err.message : '카드 등록을 마치지 못했어요. 다시 시도해 주세요.';
  }
});
</script>

<template>
  <AppShell>
    <div class="mx-auto flex max-w-[400px] flex-col items-center gap-4 px-6 py-24 text-center">
      <template v-if="state === 'working'">
        <p class="text-base text-foreground">카드 등록을 마무리하고 있어요…</p>
        <Skeleton class="h-10 w-full" />
      </template>
      <template v-else-if="state === 'done'">
        <p class="text-base text-foreground">카드가 등록됐어요. 결제 설정으로 이동할게요.</p>
      </template>
      <template v-else>
        <p class="text-base text-foreground">{{ message }}</p>
        <RouterLink to="/settings/billing">
          <Button variant="secondary">결제 설정으로</Button>
        </RouterLink>
      </template>
    </div>
  </AppShell>
</template>
