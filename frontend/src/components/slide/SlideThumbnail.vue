<script setup>
// 미니어처 — 문서함 카드·갤러리·에디터 좌측 목록 공용. 클릭은 부모가 처리.
import SlideCanvas from './SlideCanvas.vue';

defineProps({
  template: { type: Object, required: true },
  slide: { type: Object, required: true },
});
</script>

<template>
  <div class="pointer-events-none select-none">
    <SlideCanvas :template="template" :slide="slide" />
  </div>
</template>
