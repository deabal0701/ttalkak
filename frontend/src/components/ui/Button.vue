<script setup>
// 6상태 규칙(디자인시스템 §7.4): default/hover/active/focus-visible/disabled/loading
// loading: 레이블 유지 + 좌측 스피너(폭 변동 금지), disabled: opacity .5
import { computed } from 'vue';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  variant: { type: String, default: 'primary' }, // primary|secondary|ghost|destructive
  size: { type: String, default: 'md' }, // sm|md|lg
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  type: { type: String, default: 'button' },
});

const styles = cva(
  'inline-flex items-center justify-center gap-2 rounded-md font-medium select-none ' +
    'whitespace-nowrap shrink-0 transition-colors duration-120 outline-none ' +
    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ' +
    'disabled:opacity-50 disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-slate-4 active:bg-slate-5',
        ghost: 'text-foreground hover:bg-secondary active:bg-slate-4',
        destructive: 'bg-destructive text-primary-foreground hover:opacity-90',
      },
      size: {
        sm: 'h-8 px-3 text-sm',
        md: 'h-10 px-4 text-base',
        lg: 'h-12 px-5 text-base',
      },
    },
  }
);

const classes = computed(() => cn(styles({ variant: props.variant, size: props.size })));
</script>

<template>
  <button :type="type" :class="classes" :disabled="disabled || loading">
    <svg
      v-if="loading"
      class="size-4 animate-spin"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" class="opacity-25" />
      <path d="M4 12a8 8 0 018-8" stroke="currentColor" stroke-width="4" stroke-linecap="round" />
    </svg>
    <slot />
  </button>
</template>
