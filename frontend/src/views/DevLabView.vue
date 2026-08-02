<script setup>
// 렌더 랩 (개발 전용 — 프로덕션 빌드 제외, router에서 DEV 조건 등록)
// 전 템플릿 × 전 레이아웃 픽스처 렌더로 렌더러·정의를 눈으로 검증한다.
import { ref, computed, onMounted } from 'vue';
import { api } from '@/api/client.js';
import SlideCanvas from '@/components/slide/SlideCanvas.vue';
import { sampleSlideFor } from '@/components/slide/fixtures.js';
import { cn } from '@/lib/utils.js';

const templates = ref([]);
const selectedId = ref('');
const detail = ref(null);

const slides = computed(() =>
  detail.value
    ? Object.keys(detail.value.layouts).map((layoutId) => ({
        layoutId,
        slide: sampleSlideFor(detail.value, layoutId),
      }))
    : []
);

async function select(id) {
  selectedId.value = id;
  detail.value = await api(`/api/templates/${id}`);
}

onMounted(async () => {
  const data = await api('/api/templates');
  templates.value = data.templates;
  if (templates.value.length) await select(templates.value[0].id);
});
</script>

<template>
  <div class="min-h-screen bg-muted p-6">
    <h1 class="text-xl font-bold text-foreground">렌더 랩 (dev 전용)</h1>
    <div class="mt-4 flex flex-wrap gap-2">
      <button
        v-for="t in templates"
        :key="t.id"
        type="button"
        :class="
          cn(
            'rounded-full px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selectedId === t.id
              ? 'bg-accent font-medium text-accent-foreground'
              : 'border border-border bg-background text-muted-foreground hover:text-foreground'
          )
        "
        @click="select(t.id)"
      >
        {{ t.name }}
      </button>
    </div>
    <div v-if="detail" class="mt-6 grid grid-cols-2 gap-6 xl:grid-cols-3">
      <div v-for="{ layoutId, slide } in slides" :key="layoutId">
        <p class="mb-1 text-xs font-medium text-muted-foreground">{{ layoutId }}</p>
        <div class="overflow-hidden rounded-md shadow-md">
          <SlideCanvas :template="detail" :slide="slide" />
        </div>
      </div>
    </div>
  </div>
</template>
