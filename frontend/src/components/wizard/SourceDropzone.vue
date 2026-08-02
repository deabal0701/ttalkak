<script setup>
// 참고자료 dropzone (디자인시스템 §12.2 — "접힌 dropzone, 선택 사항임을 명시").
// PDF·DOCX·TXT 업로드, URL, 또는 텍스트 직접 붙여넣기(2,000자) → 서버가 요약 →
// 위저드가 그 요약을 아웃라인에 넘긴다. 주제란(300자)에 안 들어가는 긴 정리는 여기로.
import { ref, computed } from 'vue';
import { RouterLink } from 'vue-router';
import { api, upload, ApiError } from '@/api/client.js';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  modelValue: { type: Object, default: null }, // { label, kind, topic, summary, keyPoints, sourceText, chars }
  lock: { type: String, default: '' }, // '' | 'guest'(비로그인) | 'plan'(Free) — 잠금 사유
});
const emit = defineEmits(['update:modelValue']);

const ACCEPT = '.pdf,.docx,.txt,.md';

const TEXT_MAX = 2000; // 서버 zod와 동일 — 그 이상은 파일 업로드 경로가 맞다
const TEXT_MIN = 50;

const open = ref(Boolean(props.modelValue));
const dragging = ref(false);
const loading = ref(false);
const error = ref('');
const url = ref('');
const fileInput = ref(null);
const pasteOpen = ref(false);
const pasteText = ref('');

const pasteLength = computed(() => pasteText.value.trim().length);
const pasteReady = computed(() => pasteLength.value >= TEXT_MIN && pasteLength.value <= TEXT_MAX);

const source = computed(() => props.modelValue);
const locked = computed(() => Boolean(props.lock));
const busyLabel = computed(() => (loading.value ? '자료를 읽고 요약하는 중이에요…' : ''));

function fail(err) {
  error.value =
    err instanceof ApiError && err.message
      ? err.message
      : '자료를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.';
}

async function run(task) {
  if (locked.value || loading.value) return;
  loading.value = true;
  error.value = '';
  try {
    const { source: result } = await task();
    emit('update:modelValue', result);
    open.value = true;
  } catch (err) {
    fail(err);
  } finally {
    loading.value = false;
  }
}

function pickFile(file) {
  if (!file) return;
  run(() => upload('/api/documents/upload', file));
}

function onDrop(event) {
  dragging.value = false;
  pickFile(event.dataTransfer?.files?.[0]);
}

function onSelect(event) {
  pickFile(event.target.files?.[0]);
  if (fileInput.value) fileInput.value.value = '';
}

function submitUrl() {
  const value = url.value.trim();
  if (!value) return;
  run(async () => {
    const data = await api('/api/documents/from-url', { method: 'POST', body: { url: value } });
    url.value = '';
    return data;
  });
}

function submitText() {
  if (!pasteReady.value) return;
  run(async () => {
    const data = await api('/api/documents/from-text', {
      method: 'POST',
      body: { text: pasteText.value.trim() },
    });
    pasteText.value = '';
    pasteOpen.value = false;
    return data;
  });
}

function clear() {
  emit('update:modelValue', null);
  error.value = '';
}
</script>

<template>
  <div class="rounded-lg border border-border bg-card">
    <!-- 접힌 상태: 선택 사항임이 드러나게 -->
    <button
      type="button"
      class="flex w-full items-center justify-between rounded-lg px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="flex min-w-0 items-center gap-2">
        <span class="text-sm font-medium text-foreground">참고자료</span>
        <span class="text-sm text-muted-foreground">선택 사항</span>
        <span
          v-if="source"
          class="truncate rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground"
        >
          {{ source.label }}
        </span>
      </span>
      <svg
        class="size-4 shrink-0 text-muted-foreground transition-transform duration-200"
        :class="open && 'rotate-180'"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        aria-hidden="true"
      >
        <path d="M5 8l5 5 5-5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <div v-if="open" class="border-t border-border p-4">
      <!-- 잠금 안내 — 비로그인과 Free는 다음 행동이 다르므로 분기한다 -->
      <div v-if="locked" class="flex flex-col items-start gap-2">
        <p class="text-sm text-muted-foreground">
          {{
            lock === 'guest'
              ? '로그인하면 문서·URL·텍스트를 참고자료로 쓸 수 있어요.'
              : '문서·URL·텍스트를 참고자료로 쓰는 기능은 Pro 플랜에서 사용할 수 있어요.'
          }}
        </p>
        <RouterLink :to="lock === 'guest' ? '/auth' : '/pricing'">
          <Button variant="secondary" size="sm">
            {{ lock === 'guest' ? '로그인' : 'Pro 알아보기' }}
          </Button>
        </RouterLink>
      </div>

      <!-- 처리 결과 -->
      <div v-else-if="source" class="flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3 rounded-md bg-muted p-3">
          <div class="min-w-0">
            <p class="truncate text-sm font-medium text-foreground">{{ source.label }}</p>
            <p class="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {{ source.chars.toLocaleString() }}자 읽음 · 핵심 {{ source.keyPoints.length }}개 정리
            </p>
          </div>
          <Button variant="ghost" size="sm" @click="clear">제거</Button>
        </div>
        <ul class="flex flex-col gap-1">
          <li
            v-for="(point, i) in source.keyPoints.slice(0, 4)"
            :key="i"
            class="truncate text-sm text-muted-foreground"
          >
            · {{ point }}
          </li>
        </ul>
      </div>

      <!-- 입력 -->
      <div v-else class="flex flex-col gap-3">
        <div
          :class="
            cn(
              'flex flex-col items-center gap-1 rounded-md border border-dashed px-4 py-6 text-center transition-colors duration-120',
              dragging ? 'border-primary bg-secondary' : 'border-input',
              loading && 'opacity-60'
            )
          "
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <p v-if="loading" class="text-sm text-muted-foreground">{{ busyLabel }}</p>
          <template v-else>
            <p class="text-sm text-foreground">
              PDF · DOCX · TXT 파일을 끌어다 놓거나
              <button
                type="button"
                class="font-medium text-primary underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                @click="fileInput?.click()"
              >
                파일 선택
              </button>
            </p>
            <p class="text-xs text-muted-foreground">최대 20MB · 원문은 30일 후 자동 삭제돼요</p>
          </template>
          <input
            ref="fileInput"
            type="file"
            class="hidden"
            :accept="ACCEPT"
            @change="onSelect"
          />
        </div>

        <form class="flex items-center gap-2" @submit.prevent="submitUrl">
          <Input
            v-model="url"
            type="url"
            class="flex-1"
            placeholder="또는 참고할 웹페이지 주소 붙여넣기"
            :disabled="loading"
          />
          <Button variant="secondary" type="submit" :loading="loading" :disabled="!url.trim()">
            가져오기
          </Button>
        </form>

        <!-- 텍스트 직접 붙여넣기 — 주제란(300자)에 안 들어가는 긴 정리를 파일 저장 없이 -->
        <button
          v-if="!pasteOpen"
          type="button"
          class="self-start text-sm text-muted-foreground underline underline-offset-2 outline-none transition-colors duration-120 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          @click="pasteOpen = true"
        >
          또는 정리한 내용을 직접 붙여넣기
        </button>
        <div v-else class="flex flex-col gap-2">
          <textarea
            v-model="pasteText"
            rows="6"
            class="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors duration-120 placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            :placeholder="`발표에 담을 내용을 붙여넣으세요 (${TEXT_MIN}~${TEXT_MAX.toLocaleString()}자). AI가 요약해 아웃라인에 반영해요.`"
            :disabled="loading"
          />
          <div class="flex items-center justify-between gap-2">
            <span
              class="text-xs tabular-nums"
              :class="pasteLength > TEXT_MAX ? 'text-danger-text' : 'text-muted-foreground'"
            >
              {{ pasteLength.toLocaleString() }} / {{ TEXT_MAX.toLocaleString() }}자
            </span>
            <Button
              variant="secondary"
              size="sm"
              :loading="loading"
              :disabled="!pasteReady"
              @click="submitText"
            >
              이 내용으로 정리
            </Button>
          </div>
        </div>
      </div>

      <p v-if="error" class="mt-3 text-sm text-danger-text">{{ error }}</p>
    </div>
  </div>
</template>
