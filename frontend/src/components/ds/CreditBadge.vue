<script setup>
// 크레딧 표시 (디자인시스템 §7.2) — ✦ + tabular-nums, primary 색 (별도 골드색 금지 §3.3)
defineProps({
  amount: { type: Number, required: true },
});
</script>

<template>
  <span class="inline-flex items-center gap-1 font-medium text-primary tabular-nums">
    <span aria-hidden="true">✦</span>{{ amount.toLocaleString('ko-KR') }}
    <span class="sr-only">크레딧</span>
  </span>
</template>
