<script setup>
// 공유 뷰어 (디자인시스템 §12.7) — 읽기 전용. 상단 미니 바 + "나도 딸깍으로 만들기" CTA(유입 퍼널).
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import BrandLogo from '@/components/ds/BrandLogo.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Card from '@/components/ui/Card.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { api, ApiError } from '@/api/client.js';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const router = useRouter();

const state = ref('loading'); // loading | locked | ready | error
const errorMessage = ref('');
const deck = ref(null);
const template = ref(null);
const password = ref('');
const unlocking = ref(false);
const passwordError = ref('');
const activeIndex = ref(0);

const slides = computed(() => deck.value?.doc?.slides ?? []);

async function load() {
  try {
    const data = await api(`/api/share/${route.params.token}`);
    deck.value = data.deck;
    template.value = await api(`/api/templates/${data.deck.templateId}`);
    state.value = 'ready';
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      state.value = 'locked';
    } else {
      state.value = 'error';
      errorMessage.value =
        err.code === 'SHARE_EXPIRED'
          ? '만료된 링크입니다. 문서 주인에게 새 링크를 요청해 주세요.'
          : '문서를 찾을 수 없습니다. 링크가 해제되었을 수 있어요.';
    }
  }
}

async function unlock() {
  unlocking.value = true;
  passwordError.value = '';
  try {
    await api(`/api/share/${route.params.token}/unlock`, {
      method: 'POST',
      body: { password: password.value },
    });
    state.value = 'loading';
    await load();
  } catch (err) {
    passwordError.value =
      err.code === 'RATE_LIMITED'
        ? '시도가 너무 많아요. 잠시 후 다시 시도해 주세요.'
        : '비밀번호가 올바르지 않습니다.';
  } finally {
    unlocking.value = false;
  }
}

function move(delta) {
  activeIndex.value = Math.min(slides.value.length - 1, Math.max(0, activeIndex.value + delta));
}

function onKeydown(e) {
  if (state.value !== 'ready') return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') move(1);
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') move(-1);
}

onMounted(() => {
  load();
  window.addEventListener('keydown', onKeydown);
});
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

function present() {
  router.push(`/s/${route.params.token}/present`);
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-background">
    <!-- 미니 바 — 공유가 곧 유입 퍼널 (§12.7) -->
    <header class="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
      <div class="flex min-w-0 items-center gap-3">
        <RouterLink to="/" class="shrink-0" aria-label="딸깍 슬라이드 홈">
          <BrandLogo size="sm" />
        </RouterLink>
        <span v-if="deck" class="truncate text-sm text-muted-foreground">{{ deck.title }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Button v-if="state === 'ready'" variant="secondary" size="sm" @click="present">발표 모드</Button>
        <RouterLink to="/">
          <Button size="sm">나도 딸깍으로 만들기</Button>
        </RouterLink>
      </div>
    </header>

    <!-- 비밀번호 게이트 (§12.7) -->
    <div v-if="state === 'locked'" class="flex flex-1 items-center justify-center px-6 py-16">
      <Card class="w-full max-w-[400px] p-8">
        <h1 class="text-center text-xl font-semibold text-foreground">비밀번호가 필요해요</h1>
        <p class="mt-2 text-center text-sm text-muted-foreground">
          이 문서는 비밀번호로 보호되어 있습니다.
        </p>
        <form class="mt-6 flex flex-col gap-3" @submit.prevent="unlock">
          <Input
            v-model="password"
            type="password"
            placeholder="비밀번호"
            :invalid="Boolean(passwordError)"
            autofocus
          />
          <p v-if="passwordError" class="text-sm text-danger-text">{{ passwordError }}</p>
          <Button type="submit" :loading="unlocking">열기</Button>
        </form>
      </Card>
    </div>

    <div v-else-if="state === 'error'" class="flex flex-1 items-center justify-center px-6">
      <div class="text-center">
        <p class="text-base text-foreground">{{ errorMessage }}</p>
        <RouterLink to="/" class="mt-4 inline-block">
          <Button variant="secondary">딸깍 슬라이드 둘러보기</Button>
        </RouterLink>
      </div>
    </div>

    <div v-else-if="state === 'loading'" class="flex flex-1 gap-4 p-6">
      <Skeleton class="h-full w-[180px]" />
      <Skeleton class="h-[420px] flex-1" />
    </div>

    <!-- 읽기 전용 뷰어 -->
    <div v-else class="flex min-h-0 flex-1">
      <nav class="hidden w-[180px] shrink-0 overflow-y-auto border-r border-border bg-muted p-2 md:block">
        <button
          v-for="(slide, i) in slides"
          :key="i"
          type="button"
          :class="
            cn(
              'mb-2 flex w-full items-start gap-1.5 rounded-md p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeIndex === i ? 'ring-2 ring-primary' : 'hover:bg-secondary'
            )
          "
          @click="activeIndex = i"
        >
          <span class="w-4 shrink-0 pt-1 text-xs text-muted-foreground tabular-nums">{{ i + 1 }}</span>
          <span class="flex-1 overflow-hidden rounded-sm border border-border bg-card">
            <SlideThumbnail :template="template" :slide="slide" />
          </span>
        </button>
      </nav>

      <main class="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 bg-slate-3 p-6 md:p-12">
        <div class="w-full max-w-[1000px] overflow-hidden rounded-lg shadow-lg">
          <SlideThumbnail v-if="slides[activeIndex]" :template="template" :slide="slides[activeIndex]" />
        </div>
        <div class="flex items-center gap-4">
          <Button variant="secondary" size="sm" :disabled="activeIndex === 0" @click="move(-1)">←</Button>
          <span class="text-sm text-muted-foreground tabular-nums">
            {{ activeIndex + 1 }} / {{ slides.length }}
          </span>
          <Button
            variant="secondary"
            size="sm"
            :disabled="activeIndex >= slides.length - 1"
            @click="move(1)"
          >
            →
          </Button>
        </div>
      </main>
    </div>
  </div>
</template>
