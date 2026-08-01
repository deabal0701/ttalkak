<script setup>
// 생성 위저드 (디자인시스템 §12.2) — 미니 헤더 + 단일 컬럼 720px + sticky 액션 바.
// ➊ 옵션 → ➋ 아웃라인(스트리밍) → ➌ 템플릿 선택 → 생성(StageProgress)
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { useWizardStore } from '@/stores/wizard.js';
import { useAuthStore } from '@/stores/auth.js';
import { api } from '@/api/client.js';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import SegmentedControl from '@/components/ds/SegmentedControl.vue';
import StageProgress from '@/components/ds/StageProgress.vue';
import CreditBadge from '@/components/ds/CreditBadge.vue';
import SlideThumbnail from '@/components/slide/SlideThumbnail.vue';
import SourceDropzone from '@/components/wizard/SourceDropzone.vue';
import { sampleSlide } from '@/components/slide/fixtures.js';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const router = useRouter();
const wizard = useWizardStore();
const auth = useAuthStore();

const templates = ref([]);
const templateDetails = ref({});
const loginModalOpen = ref(false);
const editingIndex = ref(-1);

const STAGES = ['아웃라인 확인', '본문 작성', '이미지 배치', '마무리'];
const COUNT_OPTIONS = [8, 12, 16, 20].map((v) => ({ value: v, label: `${v}장` }));
const TONE_OPTIONS = [
  { value: 'report', label: '보고서' },
  { value: 'presentation', label: '발표용' },
  { value: 'casual', label: '캐주얼' },
];
const LANG_OPTIONS = [
  { value: 'ko', label: '한' },
  { value: 'en', label: '영' },
];

const selectedTemplate = computed(() =>
  templates.value.find((t) => t.id === wizard.templateId)
);

// 참고자료 잠금 사유 — 비로그인과 Free는 안내와 다음 행동이 다르다 (계획서 §5.2: Pro 전용)
const sourceLock = computed(() => {
  if (!auth.loaded) return 'guest';
  if (!auth.isLoggedIn) return 'guest';
  return auth.plan === 'free' ? 'plan' : '';
});

// 자료를 붙였는데 주제가 비어 있으면 자료에서 뽑은 주제를 채워 준다 (사용자는 그대로 수정 가능).
function onSourceChange(source) {
  if (source?.topic && !wizard.topic.trim()) wizard.topic = source.topic;
}

onMounted(async () => {
  // /new는 비회원도 들어오는 라우트라 가드가 세션을 조회하지 않는다.
  // 참고자료 dropzone이 플랜을 알아야 하므로 여기서 한 번 채운다(비회원이면 401 → null).
  if (!auth.loaded) auth.loadMe();

  // 랜딩 히어로 입력값 / 비회원 초안 인계
  const draftTopic = sessionStorage.getItem('ttalkak:draft-topic');
  if (draftTopic) {
    wizard.topic = draftTopic;
    sessionStorage.removeItem('ttalkak:draft-topic');
  }
  if (!wizard.topic && wizard.restoreDraft()) {
    wizard.step = wizard.outline.length ? 3 : 1;
  }
  if (route.query.template) wizard.templateId = route.query.template;

  const data = await api('/api/templates');
  templates.value = data.templates;
  if (!wizard.templateId && templates.value.length) wizard.templateId = templates.value[0].id;
  const loaded = await Promise.all(
    data.templates.map((t) => api(`/api/templates/${t.id}`).catch(() => null))
  );
  templateDetails.value = Object.fromEntries(loaded.filter(Boolean).map((d) => [d.id, d]));
});

onUnmounted(() => wizard.unsubscribe?.());

async function submitStep1() {
  if (!wizard.topic.trim()) return;
  wizard.step = 2;
  await wizard.requestOutline();
}

async function generate() {
  if (!auth.loaded) await auth.loadMe();
  if (!auth.isLoggedIn) {
    wizard.saveDraft();
    loginModalOpen.value = true;
    return;
  }
  try {
    await wizard.startGeneration();
    wizard.step = 4;
  } catch {
    // 오류는 스토어가 보관 — 화면에 표시됨
  }
}

function openDeck() {
  router.push(`/deck/${wizard.deckId}`);
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-background">
    <!-- 미니 헤더 -->
    <header class="flex h-14 items-center justify-between border-b border-border px-6">
      <RouterLink to="/" class="text-base font-extrabold text-foreground">
        딸깍 <span class="text-primary">슬라이드</span>
      </RouterLink>
      <RouterLink to="/" aria-label="닫기" class="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground">
        <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 6 6 18M6 6l12 12" stroke-linecap="round" />
        </svg>
      </RouterLink>
    </header>

    <main class="mx-auto w-full max-w-[720px] flex-1 px-6 pb-32 pt-8">
      <!-- 스텝 인디케이터 -->
      <ol v-if="wizard.step < 4" class="mb-8 flex items-center gap-3">
        <li
          v-for="(label, i) in ['옵션', '아웃라인', '템플릿']"
          :key="label"
          class="flex items-center gap-2 after:h-px after:w-6 after:bg-border last:after:hidden"
        >
          <span
            :class="
              cn(
                'flex size-6 items-center justify-center rounded-full text-xs font-medium',
                wizard.step > i + 1 && 'bg-success text-white',
                wizard.step === i + 1 && 'bg-primary text-primary-foreground',
                wizard.step < i + 1 && 'bg-secondary text-muted-foreground'
              )
            "
          >
            <svg v-if="wizard.step > i + 1" class="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
              <path d="m5 13 4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <template v-else>{{ i + 1 }}</template>
          </span>
          <button
            type="button"
            :disabled="wizard.step <= i + 1"
            :class="cn('mr-1 text-sm', wizard.step === i + 1 ? 'font-medium text-foreground' : 'text-muted-foreground', wizard.step > i + 1 && 'hover:text-foreground')"
            @click="wizard.step = i + 1"
          >
            {{ label }}
          </button>
        </li>
      </ol>

      <!-- Step 1: 옵션 -->
      <section v-if="wizard.step === 1" class="flex flex-col gap-6">
        <div>
          <label for="topic" class="text-sm font-medium text-foreground">어떤 발표를 준비하시나요?</label>
          <textarea
            id="topic"
            v-model="wizard.topic"
            rows="2"
            class="mt-2 w-full resize-none rounded-md border border-input bg-background px-3 py-2.5 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="예: 2027년 신제품 출시 전략 보고"
            @keydown.meta.enter="submitStep1"
          />
        </div>
        <div class="flex flex-wrap items-center gap-x-8 gap-y-4">
          <div>
            <p class="mb-2 text-sm font-medium text-foreground">분량</p>
            <SegmentedControl v-model="wizard.slideCount" :options="COUNT_OPTIONS" />
          </div>
          <div>
            <p class="mb-2 text-sm font-medium text-foreground">톤</p>
            <SegmentedControl v-model="wizard.tone" :options="TONE_OPTIONS" />
          </div>
          <div>
            <p class="mb-2 text-sm font-medium text-foreground">언어</p>
            <SegmentedControl v-model="wizard.language" :options="LANG_OPTIONS" />
          </div>
        </div>
        <SourceDropzone
          v-model="wizard.source"
          :lock="sourceLock"
          @update:model-value="onSourceChange"
        />
      </section>

      <!-- Step 2: 아웃라인 -->
      <section v-else-if="wizard.step === 2" class="flex flex-col gap-3">
        <h1 class="text-xl font-semibold text-foreground">아웃라인을 확인해 주세요</h1>
        <p class="text-sm text-muted-foreground">제목을 눌러 수정하거나 순서를 바꿀 수 있어요.</p>

        <p v-if="wizard.outlineError" class="rounded-md bg-[color-mix(in_oklab,var(--color-danger)_9%,white)] p-3 text-sm text-danger-text">
          {{ wizard.outlineError }}
          <RouterLink v-if="!auth.isLoggedIn" to="/auth" class="ml-1 underline">가입하면 계속할 수 있어요</RouterLink>
        </p>

        <ul class="mt-2 flex flex-col gap-2">
          <li
            v-for="(item, i) in wizard.outline"
            :key="i"
            class="group flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2.5 transition-shadow duration-120 hover:shadow-sm"
          >
            <span class="w-5 shrink-0 text-sm text-muted-foreground tabular-nums">{{ i + 1 }}</span>
            <Input
              v-if="editingIndex === i"
              :model-value="item.title"
              class="flex-1"
              autofocus
              @update:model-value="wizard.updateTitle(i, $event)"
              @blur="editingIndex = -1"
              @keydown.enter="editingIndex = -1"
            />
            <button v-else type="button" class="flex-1 text-left text-base text-foreground" @click="editingIndex = i">
              {{ item.title }}
              <span v-if="item.summary" class="block text-xs text-muted-foreground">{{ item.summary }}</span>
            </button>
            <div class="flex shrink-0 gap-0.5 opacity-0 transition-opacity duration-120 group-hover:opacity-100 focus-within:opacity-100">
              <button type="button" aria-label="위로" class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" @click="wizard.move(i, -1)">↑</button>
              <button type="button" aria-label="아래로" class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground" @click="wizard.move(i, 1)">↓</button>
              <button type="button" aria-label="삭제" class="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-danger-text" @click="wizard.remove(i)">×</button>
            </div>
          </li>
        </ul>

        <template v-if="wizard.outlineLoading">
          <Skeleton v-for="i in 3" :key="`sk-${i}`" class="h-12" />
        </template>

        <button
          v-if="!wizard.outlineLoading"
          type="button"
          class="rounded-md border border-dashed border-border px-3 py-2.5 text-sm text-muted-foreground transition-colors duration-120 hover:border-ring hover:text-foreground"
          @click="wizard.addSlide()"
        >
          + 슬라이드 추가
        </button>
      </section>

      <!-- Step 3: 템플릿 -->
      <section v-else-if="wizard.step === 3" class="flex flex-col gap-4">
        <h1 class="text-xl font-semibold text-foreground">템플릿을 골라 주세요</h1>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          <button
            v-for="t in templates"
            :key="t.id"
            type="button"
            :class="
              cn(
                'overflow-hidden rounded-lg border text-left transition-shadow duration-120 outline-none focus-visible:ring-2 focus-visible:ring-ring',
                wizard.templateId === t.id ? 'border-primary ring-2 ring-primary' : 'border-border hover:shadow-md'
              )
            "
            @click="wizard.templateId = t.id"
          >
            <SlideThumbnail
              v-if="templateDetails[t.id]"
              :template="templateDetails[t.id]"
              :slide="sampleSlide('title-cover')"
            />
            <div v-else class="aspect-video" :style="{ background: t.colors.bg }" />
            <span class="block px-3 py-2 text-sm font-medium text-foreground">{{ t.name }}</span>
          </button>
        </div>

        <!-- 내 아웃라인으로 즉시 프리뷰 (LLM 호출 없음 — 설계서 §4.2) -->
        <div v-if="selectedTemplate && templateDetails[wizard.templateId]" class="mt-2">
          <p class="mb-2 text-sm font-medium text-foreground">
            내 아웃라인 미리보기 — {{ selectedTemplate.name }}
          </p>
          <div class="grid grid-cols-2 gap-3">
            <div class="overflow-hidden rounded-md border border-border">
              <SlideThumbnail
                :template="templateDetails[wizard.templateId]"
                :slide="{
                  layout: 'title-cover',
                  blocks: [
                    { type: 'heading', text: wizard.topic.slice(0, 30) },
                    { type: 'subheading', text: '전략기획팀 · 2027' },
                  ],
                }"
              />
            </div>
            <div class="overflow-hidden rounded-md border border-border">
              <SlideThumbnail
                :template="templateDetails[wizard.templateId]"
                :slide="{
                  layout: 'bullets-full',
                  blocks: [
                    { type: 'heading', text: (wizard.outline[2]?.title ?? wizard.outline[0]?.title ?? '목차').slice(0, 26) },
                    {
                      type: 'bullets',
                      items: wizard.outline.slice(0, 4).map((o) => ({ text: o.title.slice(0, 48), level: 0 })),
                    },
                  ],
                }"
              />
            </div>
          </div>
        </div>

        <p v-if="wizard.generateError" class="rounded-md bg-[color-mix(in_oklab,var(--color-danger)_9%,white)] p-3 text-sm text-danger-text">
          {{ wizard.generateError }}
        </p>
      </section>

      <!-- Step 4: 생성 진행 (디자인시스템 §8.2) -->
      <section v-else class="flex flex-col items-center gap-8 py-10">
        <h1 class="text-xl font-semibold text-foreground">
          {{ wizard.generating ? '프레젠테이션을 만들고 있어요' : wizard.generateError ? '생성에 실패했어요' : '완성됐어요!' }}
        </h1>
        <StageProgress
          v-if="wizard.generating"
          :stages="STAGES"
          :current-stage="wizard.stage"
          :current="wizard.current"
          :total="wizard.total"
          :message="wizard.progressMessage"
          class="max-w-[480px]"
        />
        <template v-if="wizard.generateError">
          <p class="text-center text-base text-muted-foreground">{{ wizard.generateError }}</p>
          <Button variant="secondary" @click="wizard.step = 3">다시 시도</Button>
        </template>
        <Button v-else-if="!wizard.generating" size="lg" @click="openDeck">문서 열기 →</Button>
      </section>
    </main>

    <!-- sticky 액션 바 -->
    <div
      v-if="wizard.step < 4"
      class="sticky bottom-0 border-t border-border bg-background/85 backdrop-blur"
    >
      <div class="mx-auto flex max-w-[720px] items-center justify-between px-6 py-3">
        <Button v-if="wizard.step > 1" variant="ghost" @click="wizard.step -= 1">← 이전</Button>
        <span v-else />
        <Button
          v-if="wizard.step === 1"
          :disabled="!wizard.topic.trim()"
          @click="submitStep1"
        >
          아웃라인 만들기
        </Button>
        <Button
          v-else-if="wizard.step === 2"
          :disabled="wizard.outlineLoading || wizard.outline.length === 0"
          @click="wizard.step = 3"
        >
          다음
        </Button>
        <Button v-else :disabled="!wizard.canGenerate" @click="generate">
          이대로 생성 <CreditBadge :amount="wizard.creditCost" tone="inherit" class="ml-1" />
        </Button>
      </div>
    </div>

    <!-- 비회원 생성 시 로그인 유도 (§12.2) -->
    <Modal
      :open="loginModalOpen"
      title="로그인하고 계속하기"
      size="md"
      @update:open="loginModalOpen = $event"
    >
      <p class="text-base text-muted-foreground">
        만들어 둔 아웃라인은 저장해 두었어요. 로그인하면 이어서 생성할 수 있습니다.
      </p>
      <template #footer>
        <Button variant="ghost" @click="loginModalOpen = false">닫기</Button>
        <RouterLink to="/auth">
          <Button>로그인 / 가입</Button>
        </RouterLink>
      </template>
    </Modal>
  </div>
</template>
