<script setup>
// 랜딩 (디자인시스템 §12.1): ①히어로 ②캐러셀 ③3단계 ④템플릿 ⑤요금제 요약 ⑥FAQ ⑦최종 CTA ⑧푸터(셸)
import { ref, onMounted, onUnmounted } from 'vue';
import { RouterLink } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import HeroInput from '@/components/landing/HeroInput.vue';
import Accordion from '@/components/ui/Accordion.vue';
import Card from '@/components/ui/Card.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import { useUiStore } from '@/stores/ui.js';

const ui = useUiStore();
const heroRef = ref(null);
let observer;

onMounted(() => {
  observer = new IntersectionObserver(([entry]) => (ui.pageOwnsPrimary = entry.isIntersecting), {
    threshold: 0.2,
  });
  if (heroRef.value) observer.observe(heroRef.value);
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

// 템플릿 미리보기 플레이스홀더 — S04·S10 완료 후 실제 생성 썸네일로 교체
const sampleDecks = [
  { name: '비즈니스 보고서', tone: '#1B2A52' },
  { name: '미니멀 제안서', tone: '#475569' },
  { name: 'IR 딥블랙', tone: '#111113' },
  { name: '강의자료', tone: '#166534' },
  { name: '회사소개', tone: '#3E63DD' },
  { name: '마케팅 보고', tone: '#9333EA' },
];

const faqs = [
  { q: '무료로 어디까지 쓸 수 있나요?', a: '가입 시 120크레딧(덱 약 3개 분량)이 제공됩니다. 무료 플랜은 PDF 내보내기와 워터마크가 적용됩니다.' },
  { q: '만든 자료를 PowerPoint에서 편집할 수 있나요?', a: '네. Pro 플랜에서 PPTX로 내보내면 PowerPoint·한쇼에서 그대로 편집할 수 있는 파일이 생성됩니다.' },
  { q: '이미지 저작권은 안전한가요?', a: '슬라이드에 배치되는 이미지·아이콘은 상업적 이용이 허가된 라이선스 자산만 사용하며, 출처를 기록·관리합니다.' },
  { q: '입력한 내용이 AI 학습에 사용되나요?', a: '아니요. 입력 데이터는 AI 학습에 사용되지 않으며, 업로드 문서는 30일 후 자동 파기됩니다.' },
  { q: '결제는 어떤 수단을 지원하나요?', a: '토스페이먼츠를 통해 카드 정기결제와 간편결제를 지원할 예정입니다.' },
];
</script>

<template>
  <MarketingShell>
    <!-- ① 히어로 — 유일한 장식 채도: indigo-2 → white 그라데이션 -->
    <section
      ref="heroRef"
      class="bg-linear-to-b from-indigo-2 to-background px-6 pb-24 pt-20 md:pt-28"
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
      </div>
    </section>

    <!-- ② 결과물 캐러셀 (저속 자동 흐름, hover·reduced-motion 시 정지) -->
    <section class="overflow-hidden px-0 py-16" aria-label="생성 결과 예시">
      <div class="marquee flex w-max gap-5">
        <div
          v-for="(deck, i) in [...sampleDecks, ...sampleDecks]"
          :key="i"
          class="flex aspect-video w-64 shrink-0 flex-col justify-between rounded-lg p-5 text-white shadow-sm"
          :style="{ background: `linear-gradient(135deg, ${deck.tone}, ${deck.tone}cc)` }"
        >
          <span class="text-[10px] uppercase tracking-wider opacity-70">Ttalkak Slide</span>
          <span class="text-sm font-bold">{{ deck.name }}</span>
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

    <!-- ④ 템플릿 미리보기 -->
    <section id="templates" class="bg-muted px-6 py-24">
      <div class="mx-auto max-w-[1200px]">
        <h2 class="text-center text-2xl font-bold text-foreground">용도에 맞는 한국형 템플릿</h2>
        <p class="mt-2 text-center text-base text-muted-foreground">
          보고서·제안서·IR·강의자료 — 출시 시 10종, 계속 늘어납니다.
        </p>
        <div class="mt-10 grid grid-cols-2 gap-5 md:grid-cols-3">
          <div
            v-for="deck in sampleDecks"
            :key="deck.name"
            class="flex aspect-video flex-col justify-between rounded-lg p-5 text-white shadow-sm"
            :style="{ background: `linear-gradient(135deg, ${deck.tone}, ${deck.tone}cc)` }"
          >
            <span class="text-[10px] uppercase tracking-wider opacity-70">Template</span>
            <span class="text-sm font-bold">{{ deck.name }}</span>
          </div>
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

    <!-- ⑥ FAQ -->
    <section class="px-6 py-24">
      <div class="mx-auto max-w-[720px]">
        <h2 class="text-center text-2xl font-bold text-foreground">자주 묻는 질문</h2>
        <div class="mt-10">
          <Accordion :items="faqs" />
        </div>
      </div>
    </section>

    <!-- ⑦ 최종 CTA — 히어로와 동일 컴포넌트 재사용 -->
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
