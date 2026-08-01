<script setup>
// 템플릿 갤러리 (디자인시스템 §12.6) — 카테고리 칩 + 카드 그리드 + 미리보기 모달(lg)
// 카드 썸네일: S10 빌드 타임 미리보기 이미지 전까지 토큰 색 플레이스홀더, 모달 슬라이드 렌더는 S05 연결
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import Modal from '@/components/ui/Modal.vue';
import Button from '@/components/ui/Button.vue';
import Badge from '@/components/ui/Badge.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { api } from '@/api/client.js';
import { cn } from '@/lib/utils.js';

const router = useRouter();
const loading = ref(true);
const templates = ref([]);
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
            class="relative flex aspect-video flex-col justify-between overflow-hidden rounded-lg border border-border p-4 shadow-sm transition-shadow duration-120 group-hover:shadow-md"
            :style="{ background: t.colors.bg }"
          >
            <div class="h-1 w-8 rounded-full" :style="{ background: t.colors.accent }" />
            <div>
              <p class="text-sm font-bold" :style="{ color: t.colors.primary }">{{ t.name }}</p>
              <p class="mt-1 text-[10px]" :style="{ color: t.colors.muted }">
                {{ t.layoutIds.length }}개 레이아웃
              </p>
            </div>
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
        <div
          class="flex aspect-video flex-col justify-center gap-3 rounded-lg border border-border p-10"
          :style="{ background: preview.colors.bg }"
        >
          <div class="h-1.5 w-14 rounded-full" :style="{ background: preview.colors.accent }" />
          <p class="text-2xl font-bold" :style="{ color: preview.colors.primary }">
            {{ preview.name }}
          </p>
          <p class="text-sm" :style="{ color: preview.colors.muted }">
            표지·개조식·비교·타임라인 등 {{ preview.layoutIds.length }}개 레이아웃 구성
          </p>
        </div>
        <div class="mt-4 flex items-center gap-2">
          <Badge>{{ preview.category }}</Badge>
          <span
            v-for="(color, key) in preview.colors"
            :key="key"
            class="size-5 rounded-full border border-border"
            :style="{ background: color }"
            :title="key"
          />
        </div>
      </template>
      <template #footer>
        <Button variant="ghost" @click="preview = null">닫기</Button>
        <Button @click="startWith(preview)">이 템플릿으로 만들기</Button>
      </template>
    </Modal>
  </MarketingShell>
</template>
