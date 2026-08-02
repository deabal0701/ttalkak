<script setup>
// 마케팅 셸 (디자인시스템 §12.0): GNB 64px sticky + 풀 푸터.
// primary 1개 원칙: 히어로가 보이는 동안 GNB CTA는 ghost, 스크롤 아웃되면 primary.
import { ref, onMounted, onUnmounted } from 'vue';
import { RouterLink } from 'vue-router';
import { useUiStore } from '@/stores/ui.js';
import { useAuthStore } from '@/stores/auth.js';
import Button from '@/components/ui/Button.vue';
import BrandLogo from '@/components/ds/BrandLogo.vue';

const ui = useUiStore();
const auth = useAuthStore();
const scrolled = ref(false);

function onScroll() {
  scrolled.value = window.scrollY > 8;
}
onMounted(() => window.addEventListener('scroll', onScroll, { passive: true }));
onUnmounted(() => window.removeEventListener('scroll', onScroll));
</script>

<template>
  <div class="flex min-h-screen flex-col bg-background">
    <header
      class="sticky top-0 z-100 h-16 bg-background/85 backdrop-blur transition-[border-color] duration-120"
      :class="scrolled ? 'border-b border-border' : 'border-b border-transparent'"
    >
      <!-- 헤더는 전폭 — 로고는 왼끝, 계정 버튼은 오른끝에 붙는다 (본문 섹션만 중앙 정렬) -->
      <div class="flex h-full w-full items-center justify-between px-6 lg:px-10">
        <div class="flex items-center gap-9">
          <RouterLink to="/" aria-label="딸깍 슬라이드 홈">
            <BrandLogo />
          </RouterLink>
          <nav class="hidden items-center gap-1 text-sm font-medium text-muted-foreground md:flex">
            <a
              href="/#how"
              class="rounded-full px-3.5 py-1.5 transition-colors duration-120 hover:bg-secondary hover:text-foreground"
            >
              기능
            </a>
            <RouterLink
              to="/templates"
              class="rounded-full px-3.5 py-1.5 transition-colors duration-120 hover:bg-secondary hover:text-foreground"
              active-class="bg-secondary text-foreground"
            >
              템플릿
            </RouterLink>
            <RouterLink
              to="/pricing"
              class="rounded-full px-3.5 py-1.5 transition-colors duration-120 hover:bg-secondary hover:text-foreground"
              active-class="bg-secondary text-foreground"
            >
              요금제
            </RouterLink>
          </nav>
        </div>
        <div class="flex items-center gap-2">
          <template v-if="auth.isLoggedIn">
            <RouterLink to="/dashboard">
              <Button variant="secondary" size="sm">내 문서함</Button>
            </RouterLink>
          </template>
          <template v-else>
            <RouterLink to="/auth">
              <Button variant="ghost" size="sm">로그인</Button>
            </RouterLink>
            <RouterLink to="/auth">
              <Button
                :variant="ui.pageOwnsPrimary ? 'ghost' : 'primary'"
                size="sm"
                class="rounded-full px-4"
              >
                무료로 시작
              </Button>
            </RouterLink>
          </template>
        </div>
      </div>
    </header>

    <main class="flex-1"><slot /></main>

    <!-- 풀 푸터 — 다크 톤으로 페이지를 마감한다. 링크는 실재하는 목적지만 건다. -->
    <footer class="bg-slate-900 text-slate-400">
      <div class="mx-auto max-w-[1200px] px-6 py-14 text-sm">
        <div class="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <BrandLogo dark />
            <p class="mt-3 leading-relaxed">
              주제 한 줄로 3분 안에<br />편집 가능한 발표 자료를 완성하세요.
            </p>
          </div>
          <nav aria-label="제품">
            <p class="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">제품</p>
            <ul class="flex flex-col gap-2">
              <li><a href="/#how" class="transition-colors duration-120 hover:text-white">사용 방법</a></li>
              <li><RouterLink to="/templates" class="transition-colors duration-120 hover:text-white">템플릿</RouterLink></li>
              <li><RouterLink to="/pricing" class="transition-colors duration-120 hover:text-white">요금제</RouterLink></li>
            </ul>
          </nav>
          <nav aria-label="지원">
            <p class="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">지원</p>
            <ul class="flex flex-col gap-2">
              <li><RouterLink to="/pricing#faq" class="transition-colors duration-120 hover:text-white">자주 묻는 질문</RouterLink></li>
              <li><a href="mailto:hello@ttalkak.local" class="transition-colors duration-120 hover:text-white">문의하기</a></li>
            </ul>
          </nav>
          <nav aria-label="법적 고지">
            <p class="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">법적 고지</p>
            <ul class="flex flex-col gap-2">
              <li><RouterLink to="/terms" class="transition-colors duration-120 hover:text-white">이용약관</RouterLink></li>
              <li><RouterLink to="/privacy" class="transition-colors duration-120 hover:text-white">개인정보처리방침</RouterLink></li>
            </ul>
          </nav>
        </div>

        <div class="mt-12 border-t border-slate-800 pt-6 text-xs leading-relaxed text-slate-500">
          <!-- 사업자 등록 후 실값으로 교체 — 전자상거래법 표기 의무 항목 자리 -->
          <p>딸깍 슬라이드 · 대표: — · 사업자등록번호: — · 통신판매업 신고: — · 문의: hello@ttalkak.local</p>
          <div class="mt-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <p>© 2026 딸깍 슬라이드. All rights reserved.</p>
            <p class="flex items-center gap-1.5">
              <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <rect x="3" y="11" width="18" height="10" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              결제는 토스페이먼츠로 안전하게 처리됩니다
            </p>
          </div>
        </div>
      </div>
    </footer>
  </div>
</template>
