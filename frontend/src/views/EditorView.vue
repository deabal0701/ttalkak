<script setup>
// 에디터 (디자인시스템 §12.4) — 자체 크롬: 상단 56 / 좌 200 / 캔버스 / 우 280. 라이트 고정.
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, RouterLink, onBeforeRouteLeave } from 'vue-router';
import { toast } from 'vue-sonner';
import { useDeckStore } from '@/stores/deck.js';
import SlideEditor from '@/components/slide/SlideEditor.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const deck = useDeckStore();

const titleEditing = ref(false);
const titleDraft = ref('');
const addSlideOpen = ref(false);
const notesOpen = ref(false);
const dragIndex = ref(null);
const narrow = ref(false);

const SAVE_LABEL = {
  saved: '저장됨 ✓',
  saving: '저장 중…',
  offline: '오프라인 — 로컬 보존',
  conflict: '다른 탭에서 수정됨',
};

const layoutIds = computed(() => Object.keys(deck.template?.layouts ?? {}));
const selectedBlockData = computed(() =>
  deck.selectedBlock === null ? null : deck.activeSlide?.blocks?.[deck.selectedBlock] ?? null
);

function checkWidth() {
  narrow.value = window.innerWidth < 1024; // §12.4 최소 지원 폭
}

onMounted(async () => {
  checkWidth();
  window.addEventListener('resize', checkWidth);
  window.addEventListener('keydown', onGlobalKeydown);
  window.addEventListener('beforeunload', onBeforeUnload);
  await deck.load(route.params.id);
  titleDraft.value = deck.title;
});

onUnmounted(() => {
  window.removeEventListener('resize', checkWidth);
  window.removeEventListener('keydown', onGlobalKeydown);
  window.removeEventListener('beforeunload', onBeforeUnload);
});

onBeforeRouteLeave(async () => {
  await deck.flush();
});

function onBeforeUnload(e) {
  if (deck.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
}

function onGlobalKeydown(e) {
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return;
  if (e.key === 'z' && !e.shiftKey) {
    // 편집 중인 필드 안에서는 브라우저 기본 undo에 맡긴다
    if (document.activeElement?.isContentEditable) return;
    e.preventDefault();
    deck.undo();
  } else if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
    if (document.activeElement?.isContentEditable) return;
    e.preventDefault();
    deck.redo();
  } else if (e.key === 's') {
    e.preventDefault();
    deck.flush();
  }
}

watch(
  () => deck.saveState,
  (state) => {
    if (state === 'conflict') {
      toast.error('다른 탭에서 문서가 수정되었어요. 새로고침 후 이어서 편집해 주세요.', {
        duration: 10_000,
        action: { label: '새로고침', onClick: () => window.location.reload() },
      });
    }
  }
);

function commitTitle() {
  titleEditing.value = false;
  deck.setTitle(titleDraft.value);
}

function onDrop(to) {
  if (dragIndex.value === null) return;
  deck.moveSlide(dragIndex.value, to);
  dragIndex.value = null;
}

function addSlide(layoutId) {
  deck.addSlide(layoutId);
  addSlideOpen.value = false;
}

async function goExport() {
  await deck.flush();
  toast('내보내기는 곧 제공됩니다 (S10)');
}
</script>

<template>
  <div class="flex h-screen flex-col overflow-hidden bg-background">
    <!-- 상단 바 56px -->
    <header class="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border px-4">
      <div class="flex min-w-0 items-center gap-2">
        <RouterLink
          to="/dashboard"
          class="rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          ← 문서함
        </RouterLink>
        <input
          v-if="titleEditing"
          v-model="titleDraft"
          class="h-8 min-w-0 rounded-md border border-input px-2 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          autofocus
          @blur="commitTitle"
          @keydown.enter="commitTitle"
        />
        <button
          v-else
          type="button"
          class="group flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-base font-medium text-foreground hover:bg-secondary"
          @click="titleEditing = true; titleDraft = deck.title"
        >
          <span class="truncate">{{ deck.title }}</span>
          <span class="shrink-0 text-xs text-muted-foreground opacity-0 group-hover:opacity-100">✎</span>
        </button>
      </div>

      <span
        :class="cn('shrink-0 text-sm', deck.saveState === 'saved' ? 'text-muted-foreground' : 'text-warning-text')"
      >
        {{ SAVE_LABEL[deck.saveState] }}
      </span>

      <div class="flex shrink-0 items-center gap-2">
        <Button variant="secondary" size="sm" :disabled="!deck.canUndo" @click="deck.undo()">되돌리기</Button>
        <Button variant="secondary" size="sm" :disabled="!deck.canRedo" @click="deck.redo()">다시 실행</Button>
        <Button size="sm" @click="goExport">내보내기</Button>
      </div>
    </header>

    <p v-if="narrow" class="bg-[color-mix(in_oklab,var(--color-warning)_14%,white)] px-4 py-2 text-sm text-warning-text">
      편집은 데스크톱(가로 1024px 이상)에서 가능해요. 지금은 열람만 할 수 있습니다.
    </p>
    <p v-if="deck.error" class="px-4 py-3 text-base text-danger-text">{{ deck.error }}</p>

    <div v-if="deck.loading" class="flex flex-1 gap-4 p-4">
      <Skeleton class="w-[200px]" />
      <Skeleton class="flex-1" />
      <Skeleton class="w-[280px]" />
    </div>

    <div v-else-if="deck.doc" class="flex min-h-0 flex-1">
      <!-- 좌: 슬라이드 목록 200px -->
      <nav class="flex w-[200px] shrink-0 flex-col border-r border-border bg-muted">
        <ul class="flex-1 overflow-y-auto p-2">
          <li
            v-for="(slide, i) in deck.slides"
            :key="i"
            :draggable="!narrow"
            class="mb-2"
            @dragstart="dragIndex = i"
            @dragover.prevent
            @drop="onDrop(i)"
          >
            <button
              type="button"
              :class="
                cn(
                  'flex w-full items-start gap-1.5 rounded-md p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  deck.activeIndex === i ? 'ring-2 ring-primary' : 'hover:bg-secondary'
                )
              "
              @click="deck.activeIndex = i; deck.selectedBlock = null"
            >
              <span class="w-4 shrink-0 pt-1 text-xs text-muted-foreground tabular-nums">{{ i + 1 }}</span>
              <span class="flex-1 overflow-hidden rounded-sm border border-border bg-card">
                <SlideThumbnail :template="deck.template" :slide="slide" />
              </span>
            </button>
          </li>
        </ul>
        <div class="border-t border-border p-2">
          <Button variant="secondary" size="sm" class="w-full" :disabled="narrow" @click="addSlideOpen = true">
            + 슬라이드 추가
          </Button>
        </div>
      </nav>

      <!-- 중앙: 캔버스 -->
      <main class="flex min-w-0 flex-1 flex-col bg-slate-3">
        <div class="flex flex-1 items-center justify-center overflow-auto p-12">
          <div class="w-full max-w-[1000px] overflow-hidden rounded-lg shadow-lg">
            <SlideEditor
              v-if="deck.activeSlide && !narrow"
              :template="deck.template"
              :slide="deck.activeSlide"
              :selected-block="deck.selectedBlock"
              @select-block="deck.selectedBlock = $event"
              @edit-text="deck.setBlockText($event.index, $event.text)"
              @edit-bullet="deck.setBulletText($event.block, $event.index, $event.text)"
              @bullet-enter="deck.addBullet($event.block, $event.index)"
              @bullet-remove="deck.removeBullet($event.block, $event.index)"
              @bullet-indent="deck.indentBullet($event.block, $event.index, $event.delta)"
            />
            <SlideThumbnail v-else-if="deck.activeSlide" :template="deck.template" :slide="deck.activeSlide" />
          </div>
        </div>

        <!-- 발표자 노트 (접이식) -->
        <div class="shrink-0 border-t border-border bg-background">
          <button
            type="button"
            class="flex w-full items-center justify-between px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
            @click="notesOpen = !notesOpen"
          >
            발표자 노트
            <span>{{ notesOpen ? '▾' : '▴' }}</span>
          </button>
          <textarea
            v-if="notesOpen"
            :value="deck.activeSlide?.notes ?? ''"
            rows="4"
            class="h-[120px] w-full resize-none border-t border-border bg-background px-4 py-2 text-sm text-foreground outline-none"
            placeholder="이 슬라이드를 발표할 때 말할 내용을 적어 두세요"
            @change="deck.setNotes($event.target.value)"
          />
        </div>
      </main>

      <!-- 우: 컨텍스트 패널 280px (§12.4) -->
      <aside class="w-[280px] shrink-0 overflow-y-auto border-l border-border p-4">
        <template v-if="selectedBlockData && ['image', 'icon'].includes(selectedBlockData.type)">
          <h2 class="text-sm font-semibold text-foreground">이미지</h2>
          <div class="mt-3 overflow-hidden rounded-md border border-border">
            <img v-if="selectedBlockData.src" :src="selectedBlockData.src" :alt="selectedBlockData.alt" class="w-full" />
            <div v-else class="flex h-24 items-center justify-center text-sm text-muted-foreground">없음</div>
          </div>
          <label class="mt-4 block text-sm font-medium text-foreground" for="alt">대체 텍스트</label>
          <input
            id="alt"
            :value="selectedBlockData.alt"
            class="mt-1 h-9 w-full rounded-md border border-input px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            @change="deck.setImageAlt(deck.selectedBlock, $event.target.value)"
          />
          <p class="mt-4 text-sm text-muted-foreground">
            라이브러리 검색 교체는 S09에서 제공됩니다.
          </p>
        </template>

        <template v-else-if="selectedBlockData">
          <h2 class="text-sm font-semibold text-foreground">텍스트 블록</h2>
          <p class="mt-2 text-sm text-muted-foreground">
            캔버스에서 직접 편집할 수 있어요. 불릿은 Enter로 추가, 빈 줄에서 Backspace로 삭제,
            Tab/Shift+Tab으로 들여쓰기를 조절합니다.
          </p>
          <p class="mt-4 text-sm text-muted-foreground">AI 수정은 S09에서 제공됩니다.</p>
        </template>

        <template v-else>
          <h2 class="text-sm font-semibold text-foreground">슬라이드 {{ deck.activeIndex + 1 }}</h2>
          <p class="mt-1 text-sm text-muted-foreground">레이아웃</p>
          <div class="mt-2 grid grid-cols-2 gap-2">
            <button
              v-for="id in layoutIds"
              :key="id"
              type="button"
              :class="
                cn(
                  'rounded-md border px-2 py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  deck.activeSlide?.layout === id
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground'
                )
              "
              :disabled="narrow"
              @click="deck.changeLayout(id)"
            >
              {{ id }}
            </button>
          </div>
          <div class="mt-6 flex flex-col gap-2">
            <Button variant="secondary" size="sm" :disabled="narrow" @click="deck.duplicateSlide(deck.activeIndex)">
              슬라이드 복제
            </Button>
            <Button
              variant="ghost"
              size="sm"
              :disabled="narrow || deck.slides.length <= 1"
              @click="deck.deleteSlide(deck.activeIndex)"
            >
              슬라이드 삭제
            </Button>
          </div>
        </template>
      </aside>
    </div>

    <!-- 슬라이드 추가 모달 (§8.5 md) — 현재 템플릿이 구현한 레이아웃만 노출 -->
    <Modal
      :open="addSlideOpen"
      title="슬라이드 추가"
      size="md"
      @update:open="addSlideOpen = $event"
    >
      <div class="grid grid-cols-2 gap-3">
        <button
          v-for="id in layoutIds"
          :key="id"
          type="button"
          class="rounded-md border border-border p-3 text-left text-sm text-foreground outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring"
          @click="addSlide(id)"
        >
          {{ id }}
        </button>
      </div>
    </Modal>
  </div>
</template>
