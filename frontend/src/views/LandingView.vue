<script setup>
// 랜딩 (디자인시스템 §12.1): ①히어로(실물 미리보기) ②결과물 캐러셀 ③3단계 ④템플릿 ⑤요금제 요약 ⑥최종 CTA ⑦푸터(셸)
// 미리보기는 전부 실제 템플릿 정의 + 슬라이드 렌더러 1벌(§12.1)로 그린다 — 색면 목업 금지.
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { RouterLink } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import HeroInput from '@/components/landing/HeroInput.vue';
import Card from '@/components/ui/Card.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import { sampleSlideFor } from '@/components/slide/fixtures.js';
import { api } from '@/api/client.js';
import { useUiStore } from '@/stores/ui.js';

const ui = useUiStore();
const heroRef = ref(null);
let observer;

// 실렌더 프리뷰용 템플릿 전체 정의 — 실패해도 랜딩은 동작해야 하므로 조용히 비워 둔다
const templates = ref([]);

onMounted(async () => {
  observer = new IntersectionObserver(([entry]) => (ui.pageOwnsPrimary = entry.isIntersecting), {
    threshold: 0.2,
  });
  if (heroRef.value) observer.observe(heroRef.value);

  try {
    const data = await api('/api/templates');
    const details = await Promise.all(
      data.templates.map((t) => api(`/api/templates/${t.id}`).catch(() => null))
    );
    templates.value = details.filter(Boolean);
  } catch {
    // API 불가 시 프리뷰 섹션은 렌더하지 않는다
  }
});
onUnmounted(() => {
  observer?.disconnect();
  ui.pageOwnsPrimary = false;
});

const presets = ['주간보고', '사업 제안서', '강의자료', 'IR'];

const steps = [
  { title: '주제 입력', desc: '한 줄 주제나 문서를 넣으면 시작됩니다.' },
  { title: '아웃라인 확인', desc: 'AI가 제안한 목차를 자유롭게 다듬으세요.' },
  { title: '완성·편집', desc: '템플릿이 입혀진 덱을 바로 고치고 내보내세요.' },
];

// 히어로 부채꼴 — 표지·본문·수치 슬라이드를 겹쳐 "완성된 덱"의 인상을 준다
const heroTemplates = computed(() => templates.value.slice(0, 3));

// 캐러셀 — 템플릿마다 다른 레이아웃을 섞어 결과물의 폭을 보여준다
const CAROUSEL_LAYOUTS = [
  'title-cover',
  'big-number',
  'bullets-image-right',
  'section-divider',
  'image-full-caption',
  'quote',
];
const carouselItems = computed(() =>
  templates.value.map((t, i) => ({
    template: t,
    slide: sampleSlideFor(t, CAROUSEL_LAYOUTS[i % CAROUSEL_LAYOUTS.length]),
  }))
);

const galleryTemplates = computed(() => templates.value.slice(0, 6));
</script>

<template>
  <MarketingShell>
    <!-- ① 히어로 — 유일한 장식 채도: indigo-2 → white 그라데이션 + 실물 미리보기 -->
    <section
      ref="heroRef"
      class="bg-linear-to-b from-indigo-2 to-background px-6 pb-20 pt-20 md:pt-28"
    >
      <div class="mx-auto flex max-w-[1200px] flex-col items-center gap-6 text-center">
        <h1 class="text-4xl font-extrabold leading-[1.15] tracking-[-0.02em] text-foreground md:text-5xl">
          어떤 발표를 준비하시나요?
        </h1>
        <p class="text-[17px] text-muted-foreground">
          주제 한 줄이면 3분 안에 편집 가능한 프레젠테이션이 완성됩니다.
        </p>
        <HeroInput :presets="presets" />
        <p class="text-xs text-muted-foreground">가입 없이 아웃라인까지 무료</p>

        <!-- 실제 템플릿으로 그린 부채꼴 미리보기 (장식 — 스크린리더에는 불필요) -->
        <div
          v-if="heroTemplates.length >= 3"
          class="mt-8 flex w-full max-w-[980px] items-end justify-center"
          aria-hidden="true"
        >
          <div class="z-0 -mr-[7%] w-[44%] -rotate-2 translate-y-3 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            <SlideThumbnail :template="heroTemplates[1]" :slide="sampleSlideFor(heroTemplates[1], 'bullets-image-right')" />
          </div>
          <div class="z-10 w-[52%] overflow-hidden rounded-lg border border-border bg-card shadow-xl">
            <SlideThumbnail :template="heroTemplates[0]" :slide="sampleSlideFor(heroTemplates[0], 'title-cover')" />
          </div>
          <div class="z-0 -ml-[7%] w-[44%] rotate-2 translate-y-3 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            <SlideThumbnail :template="heroTemplates[2]" :slide="sampleSlideFor(heroTemplates[2], 'big-number')" />
          </div>
        </div>
      </div>
    </section>

    <!-- ② 결과물 캐러셀 (저속 자동 흐름, hover·reduced-motion 시 정지) — 실렌더 -->
    <section v-if="carouselItems.length" class="overflow-hidden px-0 py-16" aria-label="생성 결과 예시">
      <div class="marquee flex w-max gap-5">
        <div
          v-for="(item, i) in [...carouselItems, ...carouselItems]"
          :key="i"
          class="w-64 shrink-0 overflow-hidden rounded-lg border border-border bg-card shadow-sm"
        >
          <SlideThumbnail :template="item.template" :slide="item.slide" />
        </div>
      </div>
    </section>

    <!-- ③ 3단계 사용법 -->
    <section id="how" class="px-6 py-24">
      <div class="mx-auto max-w-[1200px]">
        <h2 class="text-center text-2xl font-bold text-foreground">딸깍, 세 번이면 끝</h2>
        <div class="mt-12 grid gap-8 md:grid-cols-3">
          <div v-for="(step, i) in steps" :key="step.title" class="flex flex-col items-center gap-3 text-center">
            <div class="flex size-12 items-center justify-center rounded-full bg-accent text-lg font-bold text-accent-foreground">
              {{ i + 1 }}
            </div>
            <h3 class="text-xl font-semibold text-foreground">{{ step.title }}</h3>
            <p class="text-base text-muted-foreground">{{ step.desc }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- ④ 템플릿 미리보기 — 실제 템플릿 정의로 렌더한 표지 -->
    <section v-if="galleryTemplates.length" id="templates" class="bg-muted px-6 py-24">
      <div class="mx-auto max-w-[1200px]">
        <h2 class="text-center text-2xl font-bold text-foreground">쓰임새에 맞는 실무 템플릿</h2>
        <p class="mt-2 text-center text-base text-muted-foreground">
          보고서·제안서·IR·강의자료 — 출시 시 10종, 계속 늘어납니다.
        </p>
        <div class="mt-10 grid grid-cols-2 gap-5 md:grid-cols-3">
          <RouterLink
            v-for="t in galleryTemplates"
            :key="t.id"
            to="/templates"
            class="group overflow-hidden rounded-lg border border-border bg-card shadow-sm transition-shadow duration-120 hover:shadow-md"
          >
            <SlideThumbnail :template="t" :slide="sampleSlideFor(t, 'title-cover')" />
            <span class="flex items-center justify-between px-4 py-3">
              <span class="text-sm font-medium text-foreground">{{ t.name }}</span>
              <Badge variant="secondary">{{ t.category }}</Badge>
            </span>
          </RouterLink>
        </div>
        <div class="mt-8 text-center">
          <RouterLink to="/templates">
            <Button variant="ghost">템플릿 전체 보기 →</Button>
          </RouterLink>
        </div>
      </div>
    </section>

    <!-- ⑤ 요금제 요약 -->
    <section class="px-6 py-24">
      <div class="mx-auto max-w-[880px]">
        <h2 class="text-center text-2xl font-bold text-foreground">필요한 만큼만, 투명하게</h2>
        <div class="mt-10 grid gap-5 md:grid-cols-2">
          <Card class="p-6">
            <h3 class="text-xl font-semibold text-foreground">Free</h3>
            <p class="mt-2 text-3xl font-bold text-foreground tabular-nums">0원</p>
            <ul class="mt-4 space-y-2 text-sm text-muted-foreground">
              <li>가입 시 120크레딧 (덱 약 3개)</li>
              <li>PDF 내보내기 · 워터마크</li>
              <li>문서 3개 저장</li>
            </ul>
          </Card>
          <Card class="border-2 border-primary p-6">
            <div class="flex items-center justify-between">
              <h3 class="text-xl font-semibold text-foreground">Pro</h3>
              <Badge variant="accent">가장 인기</Badge>
            </div>
            <p class="mt-2 text-3xl font-bold text-foreground tabular-nums">
              월 14,900원
              <span class="text-sm font-normal text-muted-foreground">(연간 시 월 11,900원)</span>
            </p>
            <ul class="mt-4 space-y-2 text-sm text-muted-foreground">
              <li>매월 1,200크레딧 (덱 약 30개)</li>
              <li>PPTX 내보내기 · 워터마크 제거</li>
              <li>전체 템플릿 · 문서 무제한</li>
            </ul>
          </Card>
        </div>
        <div class="mt-6 text-center">
          <RouterLink to="/pricing">
            <Button variant="ghost">요금제 자세히 보기 →</Button>
          </RouterLink>
        </div>
      </div>
    </section>

    <!-- ⑥ 최종 CTA — 히어로와 동일 컴포넌트 재사용 -->
    <section class="px-6 pb-28 pt-8">
      <div class="mx-auto flex max-w-[1200px] flex-col items-center gap-6 text-center">
        <h2 class="text-2xl font-bold text-foreground">지금 바로 딸깍해 보세요</h2>
        <HeroInput />
      </div>
    </section>
  </MarketingShell>
</template>

<style scoped>
.marquee {
  animation: marquee 40s linear infinite;
}
.marquee:hover {
  animation-play-state: paused;
}
@keyframes marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}
@media (prefers-reduced-motion: reduce) {
  .marquee { animation: none; }
}
</style>
