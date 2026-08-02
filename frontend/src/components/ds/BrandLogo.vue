<script setup>
// 브랜드 로고 — 마크(클릭 커서 + 스파크, favicon.svg와 동일 도형) + 워드마크.
// 모든 헤더·푸터가 이 컴포넌트를 쓴다. 마크를 바꿀 땐 public/favicon.svg도 함께 바꾼다.
defineProps({
  size: { type: String, default: 'md' }, // sm(앱 셸·미니 헤더) | md(마케팅 GNB)
  dark: { type: Boolean, default: false }, // 다크 푸터 등 어두운 바탕용
});
</script>

<template>
  <span class="inline-flex items-center" :class="size === 'sm' ? 'gap-1.5' : 'gap-2'">
    <svg
      :class="size === 'sm' ? 'size-6' : 'size-7'"
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="7" fill="#3E63DD" />
      <path d="M11 10l14.1 5.9-6.3 1.9 3.5 6.1-2.7 1.5-3.5-6.1-4.5 4.8z" fill="#fff" />
      <g stroke="#C7D3FF" stroke-width="1.8" stroke-linecap="round">
        <path d="M9.2 5.2l1.1 2.6" />
        <path d="M5 9.5l2.6 1.1" />
        <path d="M4.6 15.4l2.8-.4" />
      </g>
    </svg>
    <span
      :class="[
        'font-extrabold tracking-tight',
        size === 'sm' ? 'text-base' : 'text-lg',
        dark ? 'text-white' : 'text-foreground',
      ]"
    >
      딸깍 <span :class="dark ? 'text-indigo-400' : 'text-primary'">슬라이드</span>
    </span>
  </span>
</template>
