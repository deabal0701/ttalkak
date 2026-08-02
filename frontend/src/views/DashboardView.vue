<script setup>
// 문서함 (디자인시스템 §12.3) — 카드 그리드·검색·정렬·더보기·undo 토스트·Free 배너
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import AppShell from '@/components/shell/AppShell.vue';
import EmptyState from '@/components/ds/EmptyState.vue';
import StageProgress from '@/components/ds/StageProgress.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import { api } from '@/api/client.js';
import { cn } from '@/lib/utils.js';

const router = useRouter();
const decks = ref([]);
const nextCursor = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const query = ref('');
const sort = ref('updated');
const stats = ref(null);
const templates = ref({}); // templateId → 정의 (썸네일 렌더용)
const previewDocs = ref({}); // deckId → 첫 슬라이드
const menuOpenId = ref(null);

let debounceTimer;

const showFreeBanner = computed(
  () => stats.value?.limit && stats.value.count >= stats.value.limit
);
const noResultMessage = computed(() => `'${query.value}'에 해당하는 문서가 없어요`);
// 빈 상태 CTA가 보이는 동안에는 툴바 버튼이 primary를 양보한다 (§12.0)
const showEmptyCta = computed(() => !loading.value && decks.value.length === 0 && !query.value);

async function fetchDecks({ append = false } = {}) {
  const params = new URLSearchParams({ sort: sort.value, limit: '24' });
  if (query.value.trim()) params.set('q', query.value.trim());
  if (append && nextCursor.value) params.set('cursor', nextCursor.value);

  const data = await api(`/api/decks?${params}`);
  decks.value = append ? [...decks.value, ...data.decks] : data.decks;
  nextCursor.value = data.nextCursor;
  await loadPreviews(data.decks);
}

/** 카드 썸네일은 첫 슬라이드를 렌더러로 그린다 (S10에서 생성된 썸네일 이미지로 교체) */
async function loadPreviews(list) {
  const needed = [...new Set(list.map((d) => d.templateId))].filter((id) => !templates.value[id]);
  const loaded = await Promise.all(
    needed.map((id) => api(`/api/templates/${id}`).catch(() => null))
  );
  loaded.filter(Boolean).forEach((t) => (templates.value[t.id] = t));

  await Promise.all(
    list
      .filter((d) => d.status === 'ready' && !previewDocs.value[d.id])
      .map(async (d) => {
        const deck = await api(`/api/decks/${d.id}`).catch(() => null);
        if (deck?.doc?.slides?.length) previewDocs.value[d.id] = deck.doc.slides[0];
      })
  );
}

// 카드 메뉴는 바깥 클릭으로 닫힌다 (토글 버튼은 @click.stop이라 여기로 오지 않는다)
function closeMenu() {
  menuOpenId.value = null;
}

onMounted(async () => {
  document.addEventListener('click', closeMenu);
  try {
    stats.value = await api('/api/decks/stats');
    await fetchDecks();
  } finally {
    loading.value = false;
  }
});

onUnmounted(() => document.removeEventListener('click', closeMenu));

watch([query, sort], () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(async () => {
    loading.value = true;
    try {
      await fetchDecks();
    } finally {
      loading.value = false;
    }
  }, 300); // §12.3 검색 300ms debounce
});

async function loadMore() {
  loadingMore.value = true;
  try {
    await fetchDecks({ append: true });
  } finally {
    loadingMore.value = false;
  }
}

/** 소프트 삭제 — 확인 모달 없이 즉시 실행 + undo 토스트 (§8.3) */
async function remove(deck) {
  menuOpenId.value = null;
  decks.value = decks.value.filter((d) => d.id !== deck.id);
  await api(`/api/decks/${deck.id}`, { method: 'DELETE' });
  if (stats.value) stats.value.count -= 1;
  toast(`"${deck.title}"을(를) 삭제했어요`, {
    action: {
      label: '실행 취소',
      onClick: async () => {
        await api(`/api/decks/${deck.id}/restore`, { method: 'POST' });
        await fetchDecks();
        if (stats.value) stats.value.count += 1;
      },
    },
  });
}

async function duplicate(deck) {
  menuOpenId.value = null;
  const data = await api(`/api/decks/${deck.id}/duplicate`, { method: 'POST' });
  toast('복제했어요');
  router.push(`/deck/${data.id}`);
}

function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const minute = 60_000;
  if (diff < minute) return '방금 전';
  if (diff < 60 * minute) return `${Math.floor(diff / minute)}분 전`;
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))}시간 전`;
  return `${Math.floor(diff / (24 * 60 * minute))}일 전`;
}
</script>

<template>
  <AppShell>
    <!-- 툴바 -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-bold text-foreground">내 문서함</h1>
      <div class="flex items-center gap-2">
        <Input v-model="query" placeholder="문서 검색" class="w-[240px]" aria-label="문서 검색" />
        <select
          v-model="sort"
          class="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="정렬"
        >
          <option value="updated">최근 수정순</option>
          <option value="title">이름순</option>
        </select>
        <!-- 빈 상태에서는 EmptyState의 CTA가 그 화면의 primary다 (§12.0) -->
        <RouterLink to="/new">
          <Button :variant="showEmptyCta ? 'secondary' : 'primary'">+ 새 프레젠테이션</Button>
        </RouterLink>
      </div>
    </div>

    <!-- Free 문서 한도 배너 (§12.3) -->
    <div
      v-if="showFreeBanner"
      class="mt-6 flex items-center justify-between gap-3 rounded-md bg-[color-mix(in_oklab,var(--color-warning)_14%,white)] px-4 py-3 text-sm text-warning-text"
    >
      <span>무료 플랜은 문서 {{ stats.limit }}개까지 저장돼요.</span>
      <RouterLink to="/pricing" class="shrink-0 font-medium underline">업그레이드</RouterLink>
    </div>

    <!-- 로딩 -->
    <div v-if="loading" class="mt-8 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
      <Skeleton v-for="i in 8" :key="i" class="aspect-[4/3.2]" />
    </div>

    <!-- 빈 상태 -->
    <EmptyState v-else-if="showEmptyCta" message="첫 프레젠테이션을 만들어 보세요">
      <template #action>
        <RouterLink to="/new">
          <Button>첫 덱 만들기</Button>
        </RouterLink>
      </template>
    </EmptyState>
    <EmptyState v-else-if="decks.length === 0" :message="noResultMessage" />

    <!-- 카드 그리드 -->
    <div v-else class="mt-8 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
      <!-- 오른쪽 클릭도 ⋯ 메뉴를 연다 — 카드에서 기대되는 관례 -->
      <article
        v-for="deck in decks"
        :key="deck.id"
        class="group relative"
        @contextmenu.prevent.stop="menuOpenId = menuOpenId === deck.id ? null : deck.id"
      >
        <div class="overflow-hidden rounded-lg border border-border bg-card shadow-sm transition-shadow duration-120 group-hover:shadow-md">
          <div class="relative aspect-video bg-muted">
            <SlideThumbnail
              v-if="deck.status === 'ready' && previewDocs[deck.id] && templates[deck.templateId]"
              :template="templates[deck.templateId]"
              :slide="previewDocs[deck.id]"
            />
            <!-- 생성 중 카드 (§12.3) -->
            <div v-else-if="deck.status === 'generating'" class="flex h-full flex-col justify-center gap-2 p-4">
              <StageProgress
                :stages="['생성 중']"
                :current-stage="0"
                :current="0"
                :total="1"
                message="만들고 있어요"
              />
            </div>
            <div v-else class="flex h-full items-center justify-center text-sm text-muted-foreground">
              미리보기 준비 중
            </div>

            <div
              v-if="deck.status === 'ready'"
              class="absolute inset-0 flex items-center justify-center bg-[rgb(28_32_36/0.4)] opacity-0 transition-opacity duration-120 group-hover:opacity-100"
            >
              <RouterLink :to="`/deck/${deck.id}`">
                <Button size="sm">열기</Button>
              </RouterLink>
            </div>
          </div>
          <div class="flex items-start justify-between gap-2 p-3">
            <div class="min-w-0">
              <RouterLink
                :to="deck.status === 'ready' ? `/deck/${deck.id}` : ''"
                :class="cn('block truncate text-base font-medium text-foreground', deck.status !== 'ready' && 'pointer-events-none opacity-60')"
              >
                {{ deck.title }}
              </RouterLink>
              <p class="mt-0.5 text-sm text-muted-foreground tabular-nums">
                {{ deck.slideCount }}장 · {{ relativeTime(deck.updatedAt) }}
              </p>
            </div>
            <div class="relative shrink-0">
              <button
                type="button"
                aria-label="문서 메뉴"
                class="rounded p-1 text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                @click.stop="menuOpenId = menuOpenId === deck.id ? null : deck.id"
              >
                ⋯
              </button>
              <div
                v-if="menuOpenId === deck.id"
                class="absolute right-0 top-8 z-200 w-36 rounded-md border border-border bg-background py-1 shadow-md"
              >
                <button type="button" class="block w-full px-3 py-2 text-left text-sm text-foreground hover:bg-muted" @click="duplicate(deck)">복제</button>
                <button type="button" class="block w-full px-3 py-2 text-left text-sm text-danger-text hover:bg-muted" @click="remove(deck)">삭제</button>
              </div>
            </div>
          </div>
        </div>
      </article>
    </div>

    <!-- 더 보기 (자동 무한 스크롤 금지 §12.3) -->
    <div v-if="nextCursor" class="mt-8 flex justify-center">
      <Button variant="secondary" :loading="loadingMore" @click="loadMore">더 보기</Button>
    </div>
  </AppShell>
</template>
