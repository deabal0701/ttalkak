<script setup>
// 텍스트 블록 AI 수정 (디자인시스템 §12.4 우 패널) — 액션 리스트 + 크레딧 표기
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { api, ApiError } from '@/api/client.js';
import { useDeckStore } from '@/stores/deck.js';
import { useAuthStore } from '@/stores/auth.js';
import CreditBadge from '@/components/ds/CreditBadge.vue';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  blockIndex: { type: Number, required: true },
  cost: { type: Number, default: 1 },
});
const emit = defineEmits(['insufficient']);

const deck = useDeckStore();
const auth = useAuthStore();
const pending = ref('');

const ACTIONS = [
  { id: 'shorten', label: '더 짧게' },
  { id: 'expand', label: '더 길게' },
  { id: 'formal', label: '격식 있게' },
  { id: 'casual', label: '부드럽게' },
];

async function run(action) {
  if (pending.value) return;
  pending.value = action.id;
  try {
    const data = await api('/api/ai/edit-block', {
      method: 'POST',
      body: {
        deckId: deck.id,
        slideIndex: deck.activeIndex,
        blockIndex: props.blockIndex,
        action: action.id,
      },
    });
    deck.applyEditedBlock(props.blockIndex, data.block);
    if (auth.me) auth.me.credits = data.balance;
    toast(`${action.label} 적용됨`);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'INSUFFICIENT_CREDITS') emit('insufficient');
    else toast.error(err.message ?? 'AI 수정에 실패했어요');
  } finally {
    pending.value = '';
  }
}
</script>

<template>
  <section>
    <h3 class="flex items-center gap-1.5 text-sm font-semibold text-foreground">
      ✦ AI 수정
      <CreditBadge :amount="cost" class="text-xs" />
    </h3>
    <ul class="mt-2 flex flex-col gap-1">
      <li v-for="action in ACTIONS" :key="action.id">
        <button
          type="button"
          :disabled="Boolean(pending)"
          :class="
            cn(
              'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-120 outline-none',
              'hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
              pending && 'opacity-50'
            )
          "
          @click="run(action)"
        >
          <span class="text-foreground">· {{ action.label }}</span>
          <span v-if="pending === action.id" class="text-xs text-muted-foreground">적용 중…</span>
        </button>
      </li>
    </ul>
  </section>
</template>
