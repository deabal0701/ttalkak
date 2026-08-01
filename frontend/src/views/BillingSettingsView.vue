<script setup>
// 구독·결제 설정 (디자인시스템 §12.8). 전체 설정 페이지(프로필·크레딧 내역 탭)는 S14에서
// 이 섹션을 그대로 조립한다 — 여기서는 결제 탭만 먼저 연다.
import AppShell from '@/components/shell/AppShell.vue';
import SubscriptionPanel from '@/components/billing/SubscriptionPanel.vue';
</script>

<template>
  <AppShell>
    <div class="mx-auto max-w-[640px] px-6 py-10">
      <h1 class="text-2xl font-bold text-foreground">구독·결제</h1>
      <p class="mt-1 text-sm text-muted-foreground">
        요금제와 결제 수단을 관리하고 결제 내역을 확인할 수 있어요.
      </p>
      <div class="mt-8">
        <SubscriptionPanel />
      </div>
    </div>
  </AppShell>
</template>
