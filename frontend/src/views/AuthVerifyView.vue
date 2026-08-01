<script setup>
// 매직링크 착지 페이지 — 토큰 검증 후 문서함으로
import { ref, onMounted } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import Card from '@/components/ui/Card.vue';
import Button from '@/components/ui/Button.vue';
import { useAuthStore } from '@/stores/auth.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const status = ref('verifying'); // verifying | error

onMounted(async () => {
  const token = route.query.token;
  if (!token) {
    status.value = 'error';
    return;
  }
  try {
    await auth.verifyMagicLink(token);
    router.replace('/dashboard');
  } catch {
    status.value = 'error';
  }
});
</script>

<template>
  <MarketingShell>
    <div class="flex justify-center px-6 py-20">
      <Card class="w-full max-w-[400px] p-8 text-center">
        <template v-if="status === 'verifying'">
          <p class="text-base text-foreground">로그인하는 중…</p>
          <p class="mt-2 text-sm text-muted-foreground">잠시만 기다려 주세요.</p>
        </template>
        <template v-else>
          <p class="text-base font-medium text-foreground">링크가 만료되었어요</p>
          <p class="mt-2 text-sm text-muted-foreground">
            로그인 링크는 15분 동안 1회만 사용할 수 있습니다.
          </p>
          <RouterLink to="/auth" class="mt-6 inline-block">
            <Button>다시 요청하기</Button>
          </RouterLink>
        </template>
      </Card>
    </div>
  </MarketingShell>
</template>
