<script setup>
// 약관·개인정보처리방침 자리 — 본 문안은 S14에서, 법률 검토는 개발주 작업(INTEGRATIONS.md)
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';

const route = useRoute();
const isTerms = computed(() => route.path === '/terms');
</script>

<template>
  <MarketingShell>
    <div class="mx-auto max-w-[720px] px-6 py-20">
      <h1 class="text-3xl font-bold text-foreground">
        {{ isTerms ? '이용약관' : '개인정보처리방침' }}
      </h1>
      <p class="mt-6 text-base text-muted-foreground">
        정식 출시 전 문서가 게시될 예정입니다. 서비스 이용 관련 문의는
        <a href="mailto:hello@ttalkak.local" class="underline">hello@ttalkak.local</a>로 보내 주세요.
      </p>
    </div>
  </MarketingShell>
</template>
