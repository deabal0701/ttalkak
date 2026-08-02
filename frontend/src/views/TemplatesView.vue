<script setup>
// 템플릿 갤러리 (디자인시스템 §12.6) — 카테고리 칩 + 카드 그리드 + 미리보기 모달(lg)
// 카드·모달은 슬라이드 렌더러(S05) 프리뷰 — S10에서 빌드 타임 이미지로 최적화 예정
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import Modal from '@/components/ui/Modal.vue';
import Button from '@/components/ui/Button.vue';
import Badge from '@/components/ui/Badge.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import { sampleSlideFor, PREVIEW_LAYOUTS } from '@/components/slide/fixtures.js';
import { api } from '@/api/client.js';
import { cn } from '@/lib/utils.js';

const router = useRouter();
const loading = ref(true);
const templates = ref([]);
const details = ref({}); // id → 전체 정의 (렌더러 프리뷰용)
const categories = ref([]);
const activeCategory = ref('전체');
const preview = ref(null); // 선택된 템플릿 (모달)

const filtered = computed(() =>
  activeCategory.value === '전체'
    ? templates.value
    : templates.value.filter((t) => t.category === activeCategory.value)
);

onMounted(async () => {
  try {
    const data = await api('/api/templates');
    templates.value = data.templates;
    categories.value = ['전체', ...data.categories];
    // 전체 정의 병렬 로드 (Cache-Control로 재방문 시 캐시)
    const loaded = await Promise.all(
      data.templates.map((t) => api(`/api/templates/${t.id}`).catch(() => null))
    );
    details.value = Object.fromEntries(
      loaded.filter(Boolean).map((d) => [d.id, d])
    );
  } finally {
    loading.value = false;
  }
});

function startWith(template) {
  router.push({ path: '/new', query: { template: template.id } });
}
</script>

<template>
  <MarketingShell>
    <div class="mx-auto max-w-[1200px] px-6 py-16">
      <h1 class="text-3xl font-bold text-foreground">템플릿</h1>
      <p class="mt-2 text-base text-muted-foreground">
        용도에 맞는 템플릿을 고르면, 생성부터 내보내기까지 그 스타일로 완성됩니다.
      </p>

      <!-- 카테고리 칩 -->
      <div class="mt-8 flex flex-wrap gap-2">
        <button
          v-for="cat in categories"
          :key="cat"
          type="button"
          :class="
            cn(
              'rounded-full px-4 py-1.5 text-sm transition-colors duration-120 outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeCategory === cat
                ? 'bg-accent font-medium text-accent-foreground'
                : 'border border-border text-muted-foreground hover:text-foreground'
            )
          "
          @click="activeCategory = cat"
        >
          {{ cat }}
        </button>
      </div>

      <!-- 카드 그리드 -->
      <div class="mt-8 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-5">
        <template v-if="loading">
          <Skeleton v-for="i in 8" :key="i" class="aspect-[4/3.4]" />
        </template>
        <div
          v-for="t in filtered"
          v-else
          :key="t.id"
          class="group cursor-pointer"
          @click="preview = t"
        >
          <div
            class="relative overflow-hidden rounded-lg border border-border shadow-sm transition-shadow duration-120 group-hover:shadow-md"
          >
            <SlideThumbnail
              v-if="details[t.id]"
              :template="details[t.id]"
              :slide="sampleSlideFor(details[t.id], 'title-cover')"
            />
            <div v-else class="aspect-video" :style="{ background: t.colors.bg }" />
            <div
              class="absolute inset-0 flex items-center justify-center bg-[rgb(28_32_36/0.4)] opacity-0 transition-opacity duration-120 group-hover:opacity-100"
            >
              <Button size="sm" @click.stop="startWith(t)">이 템플릿으로 만들기</Button>
            </div>
          </div>
          <div class="mt-2 flex items-center justify-between">
            <span class="text-sm font-medium text-foreground">{{ t.name }}</span>
            <Badge>{{ t.category }}</Badge>
          </div>
        </div>
      </div>
    </div>

    <!-- 미리보기 모달 (lg) — 대표 슬라이드 캐러셀은 S05 렌더러 완성 후 연결 -->
    <Modal
      :open="Boolean(preview)"
      :title="preview?.name ?? ''"
      size="lg"
      @update:open="(v) => !v && (preview = null)"
    >
      <template v-if="preview">
        <!-- 대표 슬라이드 3장 (§12.6) — 슬라이드 렌더러 프리뷰 -->
        <div v-if="details[preview.id]" class="flex flex-col gap-3">
          <div class="overflow-hidden rounded-lg border border-border shadow-sm">
            <SlideThumbnail :template="details[preview.id]" :slide="sampleSlideFor(details[preview.id], PREVIEW_LAYOUTS[0])" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div
              v-for="layoutId in PREVIEW_LAYOUTS.slice(1)"
              :key="layoutId"
              class="overflow-hidden rounded-md border border-border"
            >
              <SlideThumbnail :template="details[preview.id]" :slide="sampleSlideFor(details[preview.id], layoutId)" />
            </div>
          </div>
        </div>
        <div class="mt-4 flex items-center gap-2">
          <Badge>{{ preview.category }}</Badge>
          <span class="text-sm text-muted-foreground">{{ preview.layoutIds.length }}개 레이아웃 구성</span>
        </div>

        <!-- 작성 가이드 — 템플릿이 스스로 "어떻게 쓰는 문서인지" 설명한다 (template.json guide) -->
        <section v-if="preview.guide" class="mt-6 rounded-lg bg-muted p-5">
          <p class="text-base text-foreground">{{ preview.guide.summary }}</p>
          <p v-if="preview.guide.audience" class="mt-2 text-sm text-muted-foreground">
            읽는 사람 — {{ preview.guide.audience }}
          </p>

          <div v-if="preview.guide.structure?.length" class="mt-5">
            <h3 class="text-sm font-semibold text-foreground">권장 구성</h3>
            <ol class="mt-2 flex flex-col gap-1.5">
              <li
                v-for="(step, i) in preview.guide.structure"
                :key="step"
                class="flex gap-2 text-sm text-muted-foreground"
              >
                <span class="w-4 shrink-0 text-right tabular-nums text-foreground">{{ i + 1 }}</span>
                <span>{{ step }}</span>
              </li>
            </ol>
          </div>

          <div v-if="preview.guide.tips?.length" class="mt-5">
            <h3 class="text-sm font-semibold text-foreground">작성 요령</h3>
            <ul class="mt-2 flex flex-col gap-1.5">
              <li
                v-for="tip in preview.guide.tips"
                :key="tip"
                class="flex gap-2 text-sm text-muted-foreground"
              >
                <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                <span>{{ tip }}</span>
              </li>
            </ul>
          </div>
        </section>
      </template>
      <template #footer>
        <Button variant="ghost" @click="preview = null">닫기</Button>
        <Button @click="startWith(preview)">이 템플릿으로 만들기</Button>
      </template>
    </Modal>
  </MarketingShell>
</template>
