<script setup>
// 문서함 플레이스홀더 — 본 구현은 S08 (§12.3). 앱 셸·인증 가드 검증용.
import { RouterLink } from 'vue-router';
import AppShell from '@/components/shell/AppShell.vue';
import EmptyState from '@/components/ds/EmptyState.vue';
import Button from '@/components/ui/Button.vue';
</script>

<template>
  <AppShell>
    <h1 class="text-2xl font-bold text-foreground">내 문서함</h1>
    <EmptyState message="첫 프레젠테이션을 만들어 보세요">
      <template #action>
        <RouterLink to="/new">
          <Button>첫 덱 만들기</Button>
        </RouterLink>
      </template>
    </EmptyState>
  </AppShell>
</template>
