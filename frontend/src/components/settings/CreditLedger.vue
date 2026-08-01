<script setup>
// 크레딧 내역 (디자인시스템 §12.8) — 테이블(sm · tabular-nums · 사유별 아이콘).
import { ref, onMounted } from 'vue';
import Card from '@/components/ui/Card.vue';
import Button from '@/components/ui/Button.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import EmptyState from '@/components/ds/EmptyState.vue';
import { api } from '@/api/client.js';

// 사유별 표기 — 아이콘은 의미를 한눈에 주기 위한 것이라 문자 하나로 충분하다
const REASON = {
  signup_bonus: { icon: '🎁', label: '가입 축하' },
  sub_grant: { icon: '✦', label: '구독 지급' },
  purchase: { icon: '＋', label: '크레딧 팩 구매' },
  generation: { icon: '▦', label: '문서 생성' },
  generation_refund: { icon: '↺', label: '생성 실패 환불' },
  expire: { icon: '⌛', label: '기간 만료 소멸' },
  refund: { icon: '↩', label: '결제 환불 회수' },
  admin: { icon: '⚙', label: '운영자 조정' },
};

const entries = ref([]);
const balance = ref(0);
const nextCursor = ref(null);
const loading = ref(true);
const loadingMore = ref(false);

const day = (v) =>
  new Date(v).toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

async function load(cursor) {
  const data = await api(`/api/me/credits?limit=30${cursor ? `&cursor=${cursor}` : ''}`);
  balance.value = data.balance;
  entries.value = cursor ? [...entries.value, ...data.entries] : data.entries;
  nextCursor.value = data.nextCursor;
}

onMounted(async () => {
  try {
    await load();
  } finally {
    loading.value = false;
  }
});

async function more() {
  loadingMore.value = true;
  try {
    await load(nextCursor.value);
  } finally {
    loadingMore.value = false;
  }
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <Card class="flex items-center justify-between p-6">
      <div>
        <h3 class="text-base font-semibold text-foreground">현재 잔액</h3>
        <p class="mt-1 text-sm text-muted-foreground">크레딧은 문서 생성과 AI 편집에 쓰여요.</p>
      </div>
      <p class="text-2xl font-bold text-foreground tabular-nums">
        {{ balance.toLocaleString('ko-KR') }}
      </p>
    </Card>

    <Skeleton v-if="loading" class="h-64" />

    <EmptyState v-else-if="!entries.length" message="아직 크레딧 사용 내역이 없어요" />

    <Card v-else class="p-6">
      <h3 class="text-base font-semibold text-foreground">사용 내역</h3>
      <div class="mt-4 overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-border text-left text-muted-foreground">
              <th class="pb-2 font-medium">일시</th>
              <th class="pb-2 font-medium">사유</th>
              <th class="pb-2 text-right font-medium">증감</th>
              <th class="pb-2 text-right font-medium">잔액</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="e in entries" :key="e.id" class="border-b border-border last:border-0">
              <td class="whitespace-nowrap py-2 text-muted-foreground tabular-nums">
                {{ day(e.createdAt) }}
              </td>
              <td class="py-2 text-foreground">
                <span class="mr-1.5" aria-hidden="true">{{ REASON[e.reason]?.icon ?? '·' }}</span>
                {{ REASON[e.reason]?.label ?? e.reason }}
                <span v-if="e.expiresAt" class="ml-1 text-xs text-muted-foreground tabular-nums">
                  ~{{ new Date(e.expiresAt).toLocaleDateString('ko-KR') }}
                </span>
              </td>
              <td
                class="py-2 text-right tabular-nums"
                :class="e.delta > 0 ? 'text-success-text' : 'text-foreground'"
              >
                {{ e.delta > 0 ? '+' : '' }}{{ e.delta.toLocaleString('ko-KR') }}
              </td>
              <td class="py-2 text-right text-muted-foreground tabular-nums">
                {{ e.balanceAfter.toLocaleString('ko-KR') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="nextCursor" class="mt-4 flex justify-center">
        <Button variant="secondary" size="sm" :loading="loadingMore" @click="more">더 보기</Button>
      </div>
    </Card>
  </section>
</template>
