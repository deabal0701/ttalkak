<script setup>
import { cn } from '@/lib/utils.js';

defineProps({ hover: { type: Boolean, default: false } });
</script>

<template>
  <div
    :class="
      cn(
        'rounded-lg border border-border bg-card shadow-sm',
        hover && 'transition-shadow duration-fast hover:shadow-md'
      )
    "
  >
    <slot />
  </div>
</template>
