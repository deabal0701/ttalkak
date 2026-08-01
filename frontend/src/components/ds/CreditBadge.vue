<script setup>
// 크레딧 표시 (디자인시스템 §7.2) — ✦ + tabular-nums, primary 색 (별도 골드색 금지 §3.3)
// tone="inherit"는 primary 버튼 안처럼 배경이 이미 채도색인 곳에서 부모 색을 물려받는다.
import { computed } from 'vue';

const props = defineProps({
  amount: { type: Number, required: true },
  tone: { type: String, default: 'primary' }, // primary | inherit
});

const toneClass = computed(() => (props.tone === 'inherit' ? '' : 'text-primary'));
</script>

<template>
  <span :class="['inline-flex items-center gap-1 font-medium tabular-nums', toneClass]">
    <span aria-hidden="true">✦</span>{{ amount.toLocaleString('ko-KR') }}
    <span class="sr-only">크레딧</span>
  </span>
</template>
