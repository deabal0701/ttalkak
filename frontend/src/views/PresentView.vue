<script setup>
// 발표 모드 (디자인시스템 §12.7) — slate-12 풀스크린, 슬라이드 중앙 fit,
// 컨트롤 바는 3초 무조작 시 자동 숨김. 키보드 ←→·Space·Escape.
// 소유자(/deck/:id/present)와 공유 링크(/s/:token/present) 양쪽에서 쓴다.
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import { api } from '@/api/client.js';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const router = useRouter();

const deck = ref(null);
const template = ref(null);
const error = ref('');
const index = ref(0);
const controlsVisible = ref(true);
const rootEl = ref(null);
let hideTimer;

const slides = computed(() => deck.value?.doc?.slides ?? []);
const isShared = computed(() => Boolean(route.params.token));

async function load() {
  try {
    if (isShared.value) {
      const data = await api(`/api/share/${route.params.token}`);
      deck.value = data.deck;
    } else {
      deck.value = await api(`/api/decks/${route.params.id}`);
    }
    template.value = await api(`/api/templates/${deck.value.templateId}`);
  } catch {
    error.value = '문서를 불러오지 못했습니다.';
  }
}

function move(delta) {
  index.value = Math.min(slides.value.length - 1, Math.max(0, index.value + delta));
}

function showControls() {
  controlsVisible.value = true;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => (controlsVisible.value = false), 3000);
}

function exit() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  router.push(isShared.value ? `/s/${route.params.token}` : `/deck/${route.params.id}`);
}

function onKeydown(e) {
  if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) {
    e.preventDefault();
    move(1);
    showControls();
  } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
    e.preventDefault();
    move(-1);
    showControls();
  } else if (e.key === 'Escape') {
    exit();
  } else if (e.key === 'f') {
    toggleFullscreen();
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await rootEl.value?.requestFullscreen();
  } catch {
    // 브라우저가 거부하면 무시 — 전체화면 없이도 동작한다
  }
}

onMounted(async () => {
  await load();
  window.addEventListener('keydown', onKeydown);
  showControls();
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown);
  clearTimeout(hideTimer);
});
</script>

<template>
  <div
    ref="rootEl"
    class="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-slate-12"
    @mousemove="showControls"
    @click="showControls"
  >
    <p v-if="error" class="text-base text-white">{{ error }}</p>

    <!-- 슬라이드 중앙 fit — 화면 비율에 맞춰 최대 크기로 -->
    <div v-else-if="template && slides.length" class="present-stage">
      <SlideThumbnail :template="template" :slide="slides[index]" />
    </div>

    <!-- 컨트롤 바 (3초 무조작 시 숨김) -->
    <div
      :class="
        cn(
          'absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-full bg-[rgb(0_0_0/0.6)] px-5 py-2.5 text-white backdrop-blur transition-opacity duration-200',
          controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        )
      "
    >
      <button
        type="button"
        class="rounded p-1 outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-40"
        :disabled="index === 0"
        aria-label="이전 슬라이드"
        @click.stop="move(-1)"
      >
        ←
      </button>
      <span class="text-sm tabular-nums">{{ index + 1 }} / {{ slides.length }}</span>
      <button
        type="button"
        class="rounded p-1 outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-40"
        :disabled="index >= slides.length - 1"
        aria-label="다음 슬라이드"
        @click.stop="move(1)"
      >
        →
      </button>
      <span class="h-4 w-px bg-white/30" aria-hidden="true" />
      <button
        type="button"
        class="rounded px-2 py-0.5 text-sm outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
        @click.stop="toggleFullscreen"
      >
        전체화면
      </button>
      <button
        type="button"
        class="rounded px-2 py-0.5 text-sm outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
        @click.stop="exit"
      >
        종료
      </button>
    </div>
  </div>
</template>

<style scoped>
/* 16:9를 화면에 맞춰 최대로 — 세로가 짧으면 높이 기준, 가로가 짧으면 너비 기준 */
.present-stage {
  width: min(100vw, calc(100vh * 16 / 9));
  aspect-ratio: 16 / 9;
}
</style>
