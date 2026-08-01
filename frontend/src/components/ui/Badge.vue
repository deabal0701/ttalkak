<script setup>
import { computed } from 'vue';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  variant: { type: String, default: 'secondary' }, // secondary|accent|success|warning|danger
});

const variantClass = computed(
  () =>
    ({
      secondary: 'bg-secondary text-secondary-foreground',
      accent: 'bg-accent text-accent-foreground',
      success: 'bg-[color-mix(in_oklab,var(--color-success)_10%,white)] text-success-text',
      warning: 'bg-[color-mix(in_oklab,var(--color-warning)_14%,white)] text-warning-text',
      danger: 'bg-[color-mix(in_oklab,var(--color-danger)_9%,white)] text-danger-text',
    })[props.variant]
);
</script>

<template>
  <span
    :class="
      cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium',
        variantClass
      )
    "
  >
    <slot />
  </span>
</template>
