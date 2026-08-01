<script setup>
// 덱 뷰어 — S08 에디터의 자리. 지금은 생성 결과를 렌더러로 확인하는 읽기 전용 화면.
import { ref, onMounted } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { api } from '@/api/client.js';
import SlideCanvas from '@/components/slide/SlideCanvas.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import Button from '@/components/ui/Button.vue';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const deck = ref(null);
const template = ref(null);
const error = ref('');
const activeIndex = ref(0);

onMounted(async () => {
  try {
    deck.value = await api(`/api/decks/${route.params.id}`);
    template.value = await api(`/api/templates/${deck.value.templateId}`);
  } catch (err) {
    error.value = err.message ?? '문서를 불러오지 못했습니다';
  }
});
</script>

<template>
  <div class="flex min-h-screen flex-col bg-background">
    <header class="flex h-14 shrink-0 items-center justify-between border-b border-border px-6">
      <div class="flex items-center gap-3">
        <RouterLink to="/dashboard" class="text-sm text-muted-foreground hover:text-foreground">
          ← 문서함
        </RouterLink>
        <span class="text-base font-medium text-foreground">{{ deck?.title ?? '' }}</span>
      </div>
      <span class="text-sm text-muted-foreground">편집 기능은 준비 중입니다</span>
    </header>

    <p v-if="error" class="p-6 text-base text-danger-text">{{ error }}</p>

    <div v-else-if="!deck || !template" class="flex flex-1 gap-4 p-6">
      <Skeleton class="h-full w-[200px]" />
      <Skeleton class="h-[420px] flex-1" />
    </div>

    <div v-else class="flex flex-1 overflow-hidden">
      <!-- 좌: 슬라이드 목록 -->
      <nav class="w-[200px] shrink-0 overflow-y-auto border-r border-border bg-muted p-3">
        <button
          v-for="(slide, i) in deck.doc.slides"
          :key="i"
          type="button"
          :class="
            cn(
              'mb-2 flex w-full gap-2 rounded-md p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeIndex === i ? 'ring-2 ring-primary' : 'hover:bg-secondary'
            )
          "
          @click="activeIndex = i"
        >
          <span class="w-4 shrink-0 pt-1 text-xs text-muted-foreground tabular-nums">{{ i + 1 }}</span>
          <span class="flex-1 overflow-hidden rounded-sm border border-border">
            <SlideCanvas :template="template" :slide="slide" />
          </span>
        </button>
      </nav>

      <!-- 중앙: 캔버스 -->
      <main class="flex flex-1 flex-col items-center justify-center gap-4 overflow-auto bg-slate-3 p-12">
        <div class="w-full max-w-[900px] overflow-hidden rounded-lg shadow-lg">
          <SlideCanvas :template="template" :slide="deck.doc.slides[activeIndex]" />
        </div>
        <p v-if="deck.doc.slides[activeIndex]?.notes" class="max-w-[900px] text-sm text-muted-foreground">
          발표자 노트: {{ deck.doc.slides[activeIndex].notes }}
        </p>
        <RouterLink to="/new">
          <Button variant="secondary" size="sm">새로 만들기</Button>
        </RouterLink>
      </main>
    </div>
  </div>
</template>
