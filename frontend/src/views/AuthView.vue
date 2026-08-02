<script setup>
// 인증 (디자인시스템 §12.8): 중앙 카드 400px, 소셜 브랜드색(앱 토큰 유일 예외), 매직링크
import { ref, onMounted, onUnmounted } from 'vue';
import { useRoute } from 'vue-router';
import { toast } from 'vue-sonner';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import { useUiStore } from '@/stores/ui.js';
import Card from '@/components/ui/Card.vue';
import Input from '@/components/ui/Input.vue';
import Button from '@/components/ui/Button.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import { sampleSlideFor } from '@/components/slide/fixtures.js';
import { api, ApiError } from '@/api/client.js';
import { useAuthStore } from '@/stores/auth.js';

const route = useRoute();
const auth = useAuthStore();
const ui = useUiStore();

// 이 화면의 주 액션은 "로그인 링크 받기"다 — GNB CTA는 물러선다 (§12.0)
onMounted(() => (ui.pageOwnsPrimary = true));
onUnmounted(() => (ui.pageOwnsPrimary = false));

const email = ref('');
const sending = ref(false);
const sent = ref(false);
const errorMsg = ref('');
const providers = ref([]);

const providerMeta = {
  google: { label: 'Google로 계속하기', bg: '#FFFFFF', fg: '#1F1F1F', border: '#DADCE0' },
  kakao: { label: '카카오로 계속하기', bg: '#FEE500', fg: '#191919', border: '#FEE500' },
  naver: { label: '네이버로 계속하기', bg: '#03C75A', fg: '#FFFFFF', border: '#03C75A' },
};

// 좌측 쇼케이스 — 실제 템플릿 렌더 3장 (실패해도 로그인 카드는 동작)
const showcase = ref([]);

onMounted(async () => {
  if (route.query.error === 'oauth') {
    toast.error('소셜 로그인에 실패했습니다. 다시 시도해 주세요.');
  }
  try {
    const data = await api('/api/auth/providers');
    providers.value = data.providers;
  } catch {
    providers.value = [];
  }
  try {
    const data = await api('/api/templates');
    const loaded = await Promise.all(
      data.templates.slice(0, 3).map((t) => api(`/api/templates/${t.id}`).catch(() => null))
    );
    showcase.value = loaded.filter(Boolean);
  } catch {
    showcase.value = [];
  }
});

async function submit() {
  errorMsg.value = '';
  const value = email.value.trim();
  if (!value) return;
  sending.value = true;
  try {
    await auth.requestMagicLink(value);
    sent.value = true;
  } catch (err) {
    errorMsg.value =
      err instanceof ApiError && err.code === 'RATE_LIMITED'
        ? '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.'
        : (err.message ?? '요청에 실패했습니다.');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <MarketingShell>
    <div
      class="mx-auto grid max-w-[1080px] items-center gap-14 px-6 py-20 lg:grid-cols-[minmax(0,1fr)_400px]"
    >
      <!-- 좌: 실물 쇼케이스 (lg 미만에서는 숨김 — 카드가 주인공) -->
      <aside v-if="showcase.length >= 3" class="hidden lg:block" aria-hidden="true">
        <h2 class="text-2xl font-bold leading-snug text-foreground">
          주제 한 줄로,<br />발표 자료가 완성됩니다
        </h2>
        <p class="mt-2 text-sm text-muted-foreground">
          표지부터 수치 슬라이드까지 — 아래는 실제 템플릿으로 그린 예시예요.
        </p>
        <div class="relative mt-8 h-[300px]">
          <div class="absolute left-0 top-8 w-[58%] -rotate-2 overflow-hidden rounded-lg border border-border bg-card shadow-md">
            <SlideThumbnail :template="showcase[1]" :slide="sampleSlideFor(showcase[1], 'big-number')" />
          </div>
          <div class="absolute right-0 top-24 w-[58%] rotate-2 overflow-hidden rounded-lg border border-border bg-card shadow-md">
            <SlideThumbnail :template="showcase[2]" :slide="sampleSlideFor(showcase[2], 'bullets-image-right')" />
          </div>
          <div class="absolute left-[12%] top-0 w-[62%] overflow-hidden rounded-lg border border-border bg-card shadow-lg">
            <SlideThumbnail :template="showcase[0]" :slide="sampleSlideFor(showcase[0], 'title-cover')" />
          </div>
        </div>
      </aside>

      <Card class="w-full max-w-[400px] justify-self-center p-8 lg:justify-self-end">
        <h1 class="text-center text-2xl font-bold text-foreground">시작하기</h1>
        <p class="mt-2 text-center text-sm text-muted-foreground">
          3분 안에 첫 프레젠테이션을 만들어 보세요
        </p>

        <!-- 소셜 로그인 — 브랜드 가이드 색 (§12.8 앱 토큰 예외) -->
        <div v-if="providers.length" class="mt-6 flex flex-col gap-2">
          <a
            v-for="p in providers"
            :key="p"
            :href="`/api/auth/oauth/${p}`"
            class="flex h-11 items-center justify-center gap-2 rounded-md border text-sm font-medium transition-opacity duration-120 hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring outline-none"
            :style="{
              background: providerMeta[p].bg,
              color: providerMeta[p].fg,
              borderColor: providerMeta[p].border,
            }"
          >
            {{ providerMeta[p].label }}
          </a>
        </div>

        <div v-if="providers.length" class="my-6 flex items-center gap-3" aria-hidden="true">
          <span class="h-px flex-1 bg-border" />
          <span class="text-xs text-muted-foreground">또는 이메일로</span>
          <span class="h-px flex-1 bg-border" />
        </div>

        <!-- 매직링크 -->
        <form v-if="!sent" class="mt-6 flex flex-col gap-3" @submit.prevent="submit">
          <Input
            v-model="email"
            type="email"
            required
            placeholder="이메일 주소"
            :invalid="Boolean(errorMsg)"
            autocomplete="email"
          />
          <p v-if="errorMsg" class="text-sm text-danger-text">{{ errorMsg }}</p>
          <Button type="submit" :loading="sending">로그인 링크 받기</Button>
        </form>
        <div v-else class="mt-6 rounded-md bg-accent p-4 text-center text-sm text-accent-foreground">
          <p class="font-medium">메일함을 확인해 주세요</p>
          <p class="mt-1">{{ email }}로 로그인 링크를 보냈습니다. 15분 안에 눌러 주세요.</p>
        </div>

        <p class="mt-6 text-center text-xs text-muted-foreground">
          계속하면
          <RouterLink to="/terms" class="underline hover:text-foreground">이용약관</RouterLink>과
          <RouterLink to="/privacy" class="underline hover:text-foreground">개인정보처리방침</RouterLink>에
          동의하는 것으로 간주됩니다.
        </p>
      </Card>
    </div>
  </MarketingShell>
</template>
