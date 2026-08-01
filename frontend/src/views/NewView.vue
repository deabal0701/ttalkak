<script setup>
// 생성 위저드 자리 — 본 구현은 S06 (§12.2). 히어로 입력값 인계 확인용.
import { RouterLink } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import Card from '@/components/ui/Card.vue';
import Button from '@/components/ui/Button.vue';

const topic = sessionStorage.getItem('ttalkak:draft-topic') ?? '';
</script>

<template>
  <MarketingShell>
    <div class="flex justify-center px-6 py-20">
      <Card class="w-full max-w-[720px] p-8 text-center">
        <h1 class="text-2xl font-bold text-foreground">생성 위저드 준비 중</h1>
        <p class="mt-3 text-base text-muted-foreground">
          아웃라인 생성 기능이 곧 열립니다.
          <template v-if="topic"> 입력하신 주제 "{{ topic }}"는 저장해 두었어요.</template>
        </p>
        <RouterLink to="/" class="mt-6 inline-block">
          <Button variant="secondary">홈으로</Button>
        </RouterLink>
      </Card>
    </div>
  </MarketingShell>
</template>
