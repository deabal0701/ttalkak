<script setup>
// 인쇄 페이지 (설계서 §13.2) — 워커의 Playwright가 여는 전용 라우트.
// 같은 슬라이드 렌더러를 쓰므로 PDF가 웹 화면과 100% 동일하다(렌더러 1벌 원칙).
// 인증은 세션이 아니라 1회용 렌더 토큰(?token=)으로 한다.
import { ref, onMounted, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import SlideCanvas from '@/components/slide/SlideCanvas.vue';
import { api } from '@/api/client.js';

const route = useRoute();
const deck = ref(null);
const template = ref(null);
const failed = ref(false);

onMounted(async () => {
  try {
    const token = route.query.token;
    const suffix = token ? `?renderToken=${encodeURIComponent(token)}` : '';
    deck.value = await api(`/api/decks/${route.params.id}${suffix}`);
    template.value = await api(`/api/templates/${deck.value.templateId}`);

    // 렌더 완료 신호 — 워커가 이 속성을 기다린다
    await nextTick();
    await document.fonts?.ready;
    // 이미지 로드까지 대기 (PDF에 빈 이미지가 박히지 않도록)
    await Promise.all(
      [...document.images].map((img) =>
        img.complete ? Promise.resolve() : new Promise((r) => {
          img.addEventListener('load', r, { once: true });
          img.addEventListener('error', r, { once: true });
        })
      )
    );
    await nextTick();
    document.body.dataset.printReady = 'true';
  } catch {
    failed.value = true;
    document.body.dataset.printReady = 'error';
  }
});
</script>

<template>
  <div class="print-root">
    <p v-if="failed" class="print-error">문서를 불러오지 못했습니다.</p>
    <template v-else-if="deck && template">
      <div
        v-for="(slide, i) in deck.doc.slides"
        :key="i"
        data-print-slide
        class="print-slide"
      >
        <SlideCanvas :template="template" :slide="slide" />
      </div>
    </template>
  </div>
</template>

<style>
/* 인쇄 페이지는 앱 크롬이 전혀 없다 — 슬라이드만 1280×720 페이지로 나열한다 */
html,
body {
  margin: 0;
  padding: 0;
  background: #fff;
}
.print-root {
  width: 1280px;
}
.print-slide {
  width: 1280px;
  height: 720px;
  overflow: hidden;
  page-break-after: always;
  break-after: page;
}
.print-slide:last-child {
  page-break-after: auto;
  break-after: auto;
}
.print-error {
  padding: 40px;
  font-size: 20px;
}
@media print {
  .print-slide {
    page-break-after: always;
  }
}
</style>
