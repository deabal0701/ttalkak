<script setup>
// 앱 셸 (디자인시스템 §12.0): GNB 56px — 로고·문서함/템플릿·CreditBadge·새로 만들기·아바타 메뉴
import { RouterLink, useRouter } from 'vue-router';
import { ref, onMounted, onUnmounted } from 'vue';
import { useAuthStore } from '@/stores/auth.js';
import Button from '@/components/ui/Button.vue';
import Badge from '@/components/ui/Badge.vue';
import CreditBadge from '@/components/ds/CreditBadge.vue';
import PastDueBanner from '@/components/billing/PastDueBanner.vue';

const auth = useAuthStore();
const router = useRouter();
const menuOpen = ref(false);
const menuRef = ref(null);

function onClickOutside(e) {
  if (menuOpen.value && menuRef.value && !menuRef.value.contains(e.target)) menuOpen.value = false;
}
onMounted(() => document.addEventListener('click', onClickOutside));
onUnmounted(() => document.removeEventListener('click', onClickOutside));

async function logout() {
  await auth.logout();
  router.push('/');
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-background">
    <header class="sticky top-0 z-100 h-14 border-b border-border bg-background">
      <div class="mx-auto flex h-full max-w-[1200px] items-center justify-between px-6">
        <div class="flex items-center gap-6">
          <RouterLink to="/dashboard" class="text-base font-extrabold text-foreground">
            딸깍 <span class="text-primary">슬라이드</span>
          </RouterLink>
          <nav class="flex items-center gap-4 text-sm text-muted-foreground">
            <RouterLink
              to="/dashboard"
              class="transition-colors duration-120 hover:text-foreground"
              active-class="font-medium text-foreground"
            >
              문서함
            </RouterLink>
            <RouterLink to="/templates" class="transition-colors duration-120 hover:text-foreground">
              템플릿
            </RouterLink>
          </nav>
        </div>
        <div class="flex items-center gap-3">
          <CreditBadge :amount="auth.credits" />
          <!--
            §12.0 primary 1개 원칙(뷰포트 동시 노출 기준)을 지키기 위해 secondary로 둔다.
            앱의 모든 화면은 자기 주 액션(문서함 "+ 새 프레젠테이션", 에디터 "내보내기" 등)을
            갖고 있고, GNB의 이 버튼은 어디서나 따라다니는 보조 진입점이다.
          -->
          <RouterLink to="/new">
            <Button variant="secondary" size="sm">새로 만들기</Button>
          </RouterLink>
          <div ref="menuRef" class="relative">
            <button
              type="button"
              class="flex size-8 items-center justify-center rounded-full bg-accent text-sm font-medium text-accent-foreground outline-none transition-shadow duration-120 focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="계정 메뉴"
              @click.stop="menuOpen = !menuOpen"
            >
              {{ (auth.user?.name || auth.user?.email || '?').slice(0, 1).toUpperCase() }}
            </button>
            <div
              v-if="menuOpen"
              class="absolute right-0 top-10 z-200 w-56 rounded-md border border-border bg-background py-1 shadow-md"
            >
              <div class="border-b border-border px-4 py-3">
                <p class="truncate text-sm font-medium text-foreground">{{ auth.user?.email }}</p>
                <p class="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge :variant="auth.plan === 'free' ? 'secondary' : 'accent'">
                    {{ auth.plan === 'free' ? 'Free' : 'Pro' }}
                  </Badge>
                  <CreditBadge :amount="auth.credits" />
                </p>
              </div>
              <RouterLink to="/settings" class="block px-4 py-2 text-sm text-foreground hover:bg-muted" @click="menuOpen = false">설정</RouterLink>
              <RouterLink v-if="auth.user?.role === 'admin'" to="/admin" class="block px-4 py-2 text-sm text-foreground hover:bg-muted" @click="menuOpen = false">운영</RouterLink>
              <RouterLink to="/pricing" class="block px-4 py-2 text-sm text-foreground hover:bg-muted" @click="menuOpen = false">요금제</RouterLink>
              <button type="button" class="block w-full px-4 py-2 text-left text-sm text-foreground hover:bg-muted" @click="logout">
                로그아웃
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>
    <!-- 결제 실패 배너 (§8.3 · 설계서 §11.4) — GNB 바로 아래 고정 -->
    <PastDueBanner />
    <main class="mx-auto w-full max-w-[1200px] flex-1 px-6 py-8"><slot /></main>
  </div>
</template>
