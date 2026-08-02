<script setup>
// 에디터 (디자인시스템 §12.4) — 자체 크롬: 상단 56 / 좌 200 / 캔버스 / 우 280. 라이트 고정.
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter, RouterLink, onBeforeRouteLeave } from 'vue-router';
import { toast } from 'vue-sonner';
import { useDeckStore } from '@/stores/deck.js';
import SlideEditor from '@/components/slide/SlideEditor.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import AiActions from '@/components/editor/AiActions.vue';
import AssetPicker from '@/components/editor/AssetPicker.vue';
import ExportModal from '@/components/editor/ExportModal.vue';
import ShareModal from '@/components/editor/ShareModal.vue';
import CheckoutModal from '@/components/billing/CheckoutModal.vue';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import CreditBadge from '@/components/ds/CreditBadge.vue';
import { api, ApiError } from '@/api/client.js';
import { useAuthStore } from '@/stores/auth.js';
import { sampleSlideFor, layoutLabel } from '@/components/slide/fixtures.js';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const router = useRouter();
const deck = useDeckStore();
const auth = useAuthStore();

const REGENERATE_COST = 4;

const titleEditing = ref(false);
const titleDraft = ref('');
const addSlideOpen = ref(false);
const templateModalOpen = ref(false);
const creditModalOpen = ref(false);
const packModalOpen = ref(false);
const exportModalOpen = ref(false);
const shareModalOpen = ref(false);
const notesOpen = ref(false);
const dragIndex = ref(null);
const narrow = ref(false);
const regenerating = ref(false);
const templates = ref([]);
const templateDetails = ref({}); // id → 전체 정의 (전환 모달 실렌더용, 모달 첫 오픈 시 로드)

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

/** 크레딧 부족 → 팩 구매 (§8.5). 모달 스택 금지이므로 부족 모달을 닫고 결제 모달로 넘긴다. */
function openCreditPack() {
  creditModalOpen.value = false;
  packModalOpen.value = true;
}

onMounted(async () => {
  checkWidth();
  window.addEventListener('resize', checkWidth);
  window.addEventListener('keydown', onGlobalKeydown);
  window.addEventListener('beforeunload', onBeforeUnload);
  await deck.load(route.params.id);
  titleDraft.value = deck.title;
  if (!auth.loaded) await auth.loadMe();
  templates.value = (await api('/api/templates').catch(() => ({ templates: [] }))).templates;
});

/** 슬라이드 재생성 (✦4) — 결과를 문서에 반영하면 자동 저장이 이어받는다 */
async function regenerateSlide() {
  if (regenerating.value) return;
  regenerating.value = true;
  try {
    const data = await api(`/api/decks/${deck.id}/slides/${deck.activeIndex}/regenerate`, {
      method: 'POST',
      body: {},
    });
    deck.replaceSlide(deck.activeIndex, data.slide);
    if (auth.me) auth.me.credits = data.balance;
    toast('슬라이드를 다시 만들었어요');
  } catch (err) {
    if (err instanceof ApiError && err.code === 'INSUFFICIENT_CREDITS') creditModalOpen.value = true;
    else toast.error(err.message ?? '재생성에 실패했어요');
  } finally {
    regenerating.value = false;
  }
}

// 전환 모달 프리뷰 — 지금 편집 중인 덱을 각 템플릿으로 실렌더한다 (색 견본 금지)
watch(templateModalOpen, async (open) => {
  if (!open || Object.keys(templateDetails.value).length) return;
  const loaded = await Promise.all(
    templates.value.map((t) => api(`/api/templates/${t.id}`).catch(() => null))
  );
  loaded.filter(Boolean).forEach((t) => (templateDetails.value[t.id] = t));
});

/** 대상 템플릿이 아는 레이아웃의 슬라이드를 골라 프리뷰한다 — 없으면 표지 샘플 */
function previewSlideFor(tpl) {
  return deck.slides.find((s) => tpl.layouts?.[s.layout]) ?? sampleSlideFor(tpl, 'title-cover');
}

/** 템플릿 전환 — 블록 불변, templateId만 교체 (설계서 §6.4) */
async function changeTemplate(templateId) {
  if (templateId === deck.templateId) {
    templateModalOpen.value = false;
    return;
  }
  await deck.flush();
  try {
    await api(`/api/decks/${deck.id}/change-template`, { method: 'POST', body: { templateId } });
    await deck.load(deck.id);
    templateModalOpen.value = false;
    toast('템플릿을 바꿨어요');
  } catch (err) {
    toast.error(err.message ?? '템플릿 전환에 실패했어요');
  }
}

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
  await deck.flush(); // 저장 후 내보내야 최신 내용이 파일에 담긴다
  exportModalOpen.value = true;
}

async function goPresent() {
  await deck.flush();
  router.push(`/deck/${deck.id}/present`);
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
          class="group flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-base font-medium text-foreground outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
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
        <Button variant="secondary" size="sm" @click="templateModalOpen = true">템플릿</Button>
        <Button variant="secondary" size="sm" @click="goPresent">발표</Button>
        <Button variant="secondary" size="sm" aria-label="공유" @click="shareModalOpen = true">
          공유
        </Button>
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
            class="flex w-full items-center justify-between px-4 py-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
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
      <aside class="flex w-[280px] shrink-0 flex-col gap-6 overflow-y-auto border-l border-border p-4">
        <!-- 이미지 블록 선택 -->
        <template v-if="selectedBlockData && ['image', 'icon'].includes(selectedBlockData.type)">
          <section>
            <h2 class="text-sm font-semibold text-foreground">이미지</h2>
            <div class="mt-2 overflow-hidden rounded-md border border-border bg-muted p-2">
              <img
                v-if="selectedBlockData.src"
                :src="selectedBlockData.src"
                :alt="selectedBlockData.alt"
                class="mx-auto max-h-24 object-contain"
              />
              <div v-else class="flex h-20 items-center justify-center text-sm text-muted-foreground">
                아직 없음
              </div>
            </div>
            <label class="mt-3 block text-sm font-medium text-foreground" for="alt">대체 텍스트</label>
            <input
              id="alt"
              :value="selectedBlockData.alt"
              class="mt-1 h-9 w-full rounded-md border border-input px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              @change="deck.setImageAlt(deck.selectedBlock, $event.target.value)"
            />
          </section>
          <AssetPicker :block-index="deck.selectedBlock" :block="selectedBlockData" />
        </template>

        <!-- 텍스트 블록 선택 -->
        <template v-else-if="selectedBlockData">
          <AiActions
            :block-index="deck.selectedBlock"
            :cost="1"
            @insufficient="creditModalOpen = true"
          />
          <p class="text-xs text-muted-foreground">
            캔버스에서 직접 편집할 수도 있어요. 불릿은 Enter로 추가, 빈 줄에서 Backspace로 삭제,
            Tab·Shift+Tab으로 들여쓰기를 조절합니다.
          </p>
        </template>

        <!-- 미선택: 슬라이드 단위 -->
        <template v-else>
          <section>
            <h2 class="text-sm font-semibold text-foreground">슬라이드 {{ deck.activeIndex + 1 }}</h2>
            <p class="mt-2 text-sm text-muted-foreground">레이아웃 변경</p>
            <div class="mt-2 grid grid-cols-2 gap-2">
              <button
                v-for="id in layoutIds"
                :key="id"
                type="button"
                :class="
                  cn(
                    'overflow-hidden rounded-md border text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    deck.activeSlide?.layout === id
                      ? 'border-primary ring-1 ring-primary'
                      : 'border-border hover:border-ring'
                  )
                "
                :disabled="narrow"
                @click="deck.changeLayout(id)"
              >
                <span class="pointer-events-none block border-b border-border">
                  <SlideThumbnail :template="deck.template" :slide="sampleSlideFor(deck.template, id)" />
                </span>
                <span
                  :class="
                    cn(
                      'block px-1.5 py-1 text-[11px] leading-tight',
                      deck.activeSlide?.layout === id ? 'font-medium text-foreground' : 'text-muted-foreground'
                    )
                  "
                >
                  {{ layoutLabel(id) }}
                </span>
              </button>
            </div>
          </section>

          <section>
            <Button
              variant="secondary"
              size="sm"
              class="w-full"
              :loading="regenerating"
              :disabled="narrow"
              @click="regenerateSlide"
            >
              ✦ 슬라이드 재생성 <CreditBadge :amount="REGENERATE_COST" tone="inherit" class="ml-1" />
            </Button>
            <div class="mt-2 flex flex-col gap-2">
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
          </section>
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
      <div class="grid grid-cols-3 gap-3">
        <button
          v-for="id in layoutIds"
          :key="id"
          type="button"
          class="overflow-hidden rounded-md border border-border text-left outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring"
          @click="addSlide(id)"
        >
          <span class="pointer-events-none block border-b border-border">
            <SlideThumbnail :template="deck.template" :slide="sampleSlideFor(deck.template, id)" />
          </span>
          <span class="block px-2 py-1.5 text-xs text-foreground">{{ layoutLabel(id) }}</span>
        </button>
      </div>
    </Modal>

    <!-- 템플릿 전환 모달 (§8.5 lg) — 블록 데이터는 그대로 유지된다 -->
    <Modal
      :open="templateModalOpen"
      title="템플릿 바꾸기"
      size="lg"
      @update:open="templateModalOpen = $event"
    >
      <p class="text-sm text-muted-foreground">
        내용은 그대로 두고 디자인만 바뀝니다. 새 템플릿에 없는 레이아웃은 기본 레이아웃으로 대체돼요.
      </p>
      <div class="mt-4 grid grid-cols-3 gap-3">
        <button
          v-for="t in templates"
          :key="t.id"
          type="button"
          :class="
            cn(
              'overflow-hidden rounded-lg border text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
              t.id === deck.templateId ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-ring'
            )
          "
          @click="changeTemplate(t.id)"
        >
          <!-- 지금 편집 중인 덱을 해당 템플릿으로 실렌더 — 정의 로딩 전에는 색 견본 폴백 -->
          <span v-if="templateDetails[t.id]" class="pointer-events-none block border-b border-border">
            <SlideThumbnail :template="templateDetails[t.id]" :slide="previewSlideFor(templateDetails[t.id])" />
          </span>
          <span v-else class="block aspect-video" :style="{ background: t.colors.bg }">
            <span class="mt-4 ml-3 block h-1 w-8 rounded-full" :style="{ background: t.colors.accent }" />
            <span class="mt-2 ml-3 block text-xs font-bold" :style="{ color: t.colors.primary }">
              {{ t.name }}
            </span>
          </span>
          <span class="block px-2 py-1.5 text-xs text-foreground">{{ t.name }}</span>
        </button>
      </div>
    </Modal>

    <!-- 내보내기 모달 (§8.5 md) -->
    <ExportModal
      v-if="deck.id"
      :open="exportModalOpen"
      :deck-id="deck.id"
      @update:open="exportModalOpen = $event"
    />

    <!-- 공유 모달 (§8.5 md) -->
    <ShareModal
      v-if="deck.id"
      :open="shareModalOpen"
      :deck-id="deck.id"
      @update:open="shareModalOpen = $event"
    />

    <!-- 크레딧 부족 모달 (§8.5 sm) -->
    <Modal
      :open="creditModalOpen"
      title="크레딧이 부족해요"
      size="sm"
      @update:open="creditModalOpen = $event"
    >
      <p class="text-base text-muted-foreground">
        남은 크레딧 <CreditBadge :amount="auth.credits" />로는 이 작업을 실행할 수 없어요.
        <template v-if="auth.isSubscribed">
          크레딧 팩을 구매하면 바로 이어서 작업할 수 있어요.
        </template>
        <template v-else> Pro로 업그레이드하면 매월 1,200크레딧이 지급됩니다. </template>
      </p>
      <!-- §8.5: 구독자는 팩 구매가 primary, 비구독자는 요금제 보기가 primary -->
      <template #footer>
        <Button variant="ghost" @click="creditModalOpen = false">닫기</Button>
        <template v-if="auth.isSubscribed">
          <Button @click="openCreditPack">크레딧 팩 구매</Button>
        </template>
        <RouterLink v-else to="/pricing">
          <Button>요금제 보기</Button>
        </RouterLink>
      </template>
    </Modal>

    <CheckoutModal
      :open="packModalOpen"
      :plan-code="auth.plan"
      intent="credits"
      @update:open="packModalOpen = $event"
    />
  </div>
</template>
