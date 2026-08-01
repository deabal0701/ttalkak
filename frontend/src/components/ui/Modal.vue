<script setup>
// 모달 체계(디자인시스템 §8.5): 크기 3종, 헤더/바디/푸터, 포커스 트랩·Escape,
// 트랜잭션 중 백드롭 닫기 금지(closeOnBackdrop=false), 모바일 바텀 시트 전환.
import { computed } from 'vue';
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogClose,
} from 'reka-ui';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  size: { type: String, default: 'md' }, // sm 400 | md 560 | lg 720
  closeOnBackdrop: { type: Boolean, default: true },
  // 트랜잭션 진행 중에는 × 도 숨긴다 — §8.5 "명시적 취소 버튼만"
  closable: { type: Boolean, default: true },
});
const emit = defineEmits(['update:open']);

const widthClass = computed(
  () => ({ sm: 'sm:max-w-[400px]', md: 'sm:max-w-[560px]', lg: 'sm:max-w-[720px]' })[props.size]
);

function onOpenChange(value) {
  emit('update:open', value);
}
</script>

<template>
  <DialogRoot :open="open" @update:open="onOpenChange">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-300 bg-[rgb(28_32_36_/_0.5)]" />
      <DialogContent
        :class="
          cn(
            'fixed z-300 bg-background shadow-lg outline-none',
            // 모바일: 바텀 시트 (풀폭, 상단 radius)
            'inset-x-0 bottom-0 rounded-t-lg',
            // 데스크톱: 중앙 모달
            'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg',
            widthClass
          )
        "
        :aria-describedby="undefined"
        @interact-outside="closeOnBackdrop ? undefined : $event.preventDefault()"
      >
        <div class="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-6 sm:hidden" aria-hidden="true" />
        <header class="flex items-center justify-between px-6 pt-5 pb-1">
          <DialogTitle class="text-xl font-semibold text-foreground">{{ title }}</DialogTitle>
          <DialogClose
            v-if="closable"
            class="rounded-md p-1 text-muted-foreground transition-colors duration-120 hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
            aria-label="닫기"
          >
            <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6 6 18M6 6l12 12" stroke-linecap="round" />
            </svg>
          </DialogClose>
        </header>
        <div class="px-6 py-4"><slot /></div>
        <footer v-if="$slots.footer" class="flex justify-end gap-2 px-6 pb-6">
          <slot name="footer" />
        </footer>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
