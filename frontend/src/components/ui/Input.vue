<script setup>
import { cn } from '@/lib/utils.js';

defineProps({
  modelValue: { type: String, default: '' },
  invalid: { type: Boolean, default: false },
});
defineEmits(['update:modelValue']);
</script>

<template>
  <input
    :value="modelValue"
    :class="
      cn(
        'h-10 w-full rounded-md border bg-background px-3 text-base text-foreground',
        'placeholder:text-muted-foreground transition-colors duration-fast outline-none',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        invalid ? 'border-danger' : 'border-input'
      )
    "
    v-bind="$attrs"
    @input="$emit('update:modelValue', $event.target.value)"
  />
</template>
