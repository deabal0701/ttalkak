<script setup>
// 분량·톤·언어 선택 (디자인시스템 §7.2) — 권장 기본값이 선택된 채 시작(원칙 3)
// options: [{ value, label, badge? }]
import { cn } from '@/lib/utils.js';

defineProps({
  modelValue: { type: [String, Number], required: true },
  options: { type: Array, required: true },
});
defineEmits(['update:modelValue']);
</script>

<template>
  <div class="inline-flex rounded-md bg-secondary p-0.5" role="radiogroup">
    <button
      v-for="opt in options"
      :key="opt.value"
      type="button"
      role="radio"
      :aria-checked="modelValue === opt.value"
      :class="
        cn(
          'inline-flex h-8 items-center gap-1 rounded-[6px] px-3 text-sm transition-colors duration-fast outline-none',
          'focus-visible:ring-2 focus-visible:ring-ring',
          modelValue === opt.value
            ? 'bg-background text-foreground shadow-sm font-medium'
            : 'text-muted-foreground hover:text-foreground'
        )
      "
      @click="$emit('update:modelValue', opt.value)"
    >
      {{ opt.label }}
      <slot name="badge" :option="opt" />
    </button>
  </div>
</template>
