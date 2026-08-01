<script setup>
// 빈 상태 (디자인시스템 §7.2·§8.3): 일러스트 + 1문장 + 액션 1개
defineProps({
  message: { type: String, required: true },
});
</script>

<template>
  <div class="flex flex-col items-center justify-center gap-4 py-16 text-center">
    <slot name="illustration">
      <div
        class="flex size-20 items-center justify-center rounded-full bg-accent"
        aria-hidden="true"
      >
        <svg class="size-10 text-accent-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="3" y="5" width="18" height="13" rx="2" />
          <path d="M3 9h18M12 21v-3" stroke-linecap="round" />
        </svg>
      </div>
    </slot>
    <p class="text-base text-muted-foreground">{{ message }}</p>
    <slot name="action" />
  </div>
</template>
