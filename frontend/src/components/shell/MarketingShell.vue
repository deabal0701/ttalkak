<script setup>
// 마케팅 셸 (디자인시스템 §12.0): GNB 64px sticky + 풀 푸터.
// primary 1개 원칙: 히어로가 보이는 동안 GNB CTA는 ghost, 스크롤 아웃되면 primary.
import { ref, onMounted, onUnmounted } from 'vue';
import { RouterLink } from 'vue-router';
import { useUiStore } from '@/stores/ui.js';
import { useAuthStore } from '@/stores/auth.js';
import Button from '@/components/ui/Button.vue';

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
      <div class="mx-auto flex h-full max-w-[1200px] items-center justify-between px-6">
        <div class="flex items-center gap-8">
          <RouterLink to="/" class="text-lg font-extrabold text-foreground">
            딸깍 <span class="text-primary">슬라이드</span>
          </RouterLink>
          <nav class="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <a href="/#how" class="transition-colors duration-120 hover:text-foreground">기능</a>
            <RouterLink to="/templates" class="transition-colors duration-120 hover:text-foreground">
              템플릿
            </RouterLink>
            <RouterLink to="/pricing" class="transition-colors duration-120 hover:text-foreground">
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
              <Button :variant="ui.pageOwnsPrimary ? 'ghost' : 'primary'" size="sm">
                무료로 시작
              </Button>
            </RouterLink>
          </template>
        </div>
      </div>
    </header>

    <main class="flex-1"><slot /></main>

    <footer class="border-t border-border bg-muted">
      <div class="mx-auto max-w-[1200px] px-6 py-10 text-sm text-muted-foreground">
        <div class="flex flex-col justify-between gap-6 md:flex-row">
          <div>
            <p class="font-bold text-foreground">딸깍 슬라이드</p>
            <p class="mt-2">주제 한 줄로 3분 안에 발표 자료를 완성하세요.</p>
          </div>
          <nav class="flex gap-6">
            <RouterLink to="/terms" class="hover:text-foreground">이용약관</RouterLink>
            <RouterLink to="/privacy" class="hover:text-foreground">개인정보처리방침</RouterLink>
            <a href="mailto:hello@ttalkak.local" class="hover:text-foreground">문의</a>
          </nav>
        </div>
        <p class="mt-8 text-xs">© 2026 딸깍 슬라이드. All rights reserved.</p>
      </div>
    </footer>
  </div>
</template>
