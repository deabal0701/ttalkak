<script setup>
// 내보내기 모달 (디자인시스템 §8.5 md) — PPTX/PDF 카드, Free는 PPTX 비활성 + 업그레이드 유도
import { ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { toast } from 'vue-sonner';
import Modal from '@/components/ui/Modal.vue';
import Button from '@/components/ui/Button.vue';
import { api } from '@/api/client.js';
import { useAuthStore } from '@/stores/auth.js';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  deckId: { type: String, required: true },
});
const emit = defineEmits(['update:open']);

const auth = useAuthStore();
const format = ref('pdf');
const state = ref('idle'); // idle | working | ready | failed
const downloadUrl = ref('');
let pollTimer;

const FORMATS = [
  { id: 'pdf', label: 'PDF', desc: '어디서나 열리는 읽기용 파일' },
  { id: 'pptx', label: 'PPTX', desc: 'PowerPoint에서 이어서 편집', proOnly: true },
];

watch(
  () => props.open,
  (open) => {
    if (open) {
      state.value = 'idle';
      downloadUrl.value = '';
    } else {
      clearTimeout(pollTimer);
    }
  }
);

async function start() {
  state.value = 'working';
  downloadUrl.value = '';
  try {
    const { id } = await api('/api/exports', {
      method: 'POST',
      body: { deckId: props.deckId, format: format.value },
    });
    poll(id, 0);
  } catch (err) {
    state.value = 'failed';
    toast.error(err.message ?? '내보내기에 실패했어요');
  }
}

function poll(id, attempt) {
  if (attempt > 60) {
    state.value = 'failed';
    toast.error('시간이 오래 걸리고 있어요. 잠시 후 다시 시도해 주세요.');
    return;
  }
  pollTimer = setTimeout(async () => {
    try {
      const data = await api(`/api/exports/${id}`);
      if (data.state === 'ready') {
        downloadUrl.value = data.downloadUrl;
        state.value = 'ready';
      } else if (data.state === 'failed') {
        state.value = 'failed';
        toast.error('파일을 만들지 못했어요. 다시 시도해 주세요.');
      } else {
        poll(id, attempt + 1);
      }
    } catch {
      poll(id, attempt + 1);
    }
  }, 1000);
}
</script>

<template>
  <Modal
    :open="open"
    title="내보내기"
    size="md"
    :close-on-backdrop="state !== 'working'"
    @update:open="emit('update:open', $event)"
  >
    <div class="grid grid-cols-2 gap-3">
      <button
        v-for="f in FORMATS"
        :key="f.id"
        type="button"
        :disabled="f.proOnly && auth.plan === 'free'"
        :class="
          cn(
            'rounded-lg border p-4 text-left outline-none transition-colors duration-120 focus-visible:ring-2 focus-visible:ring-ring',
            format === f.id ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-ring',
            f.proOnly && auth.plan === 'free' && 'cursor-not-allowed opacity-50'
          )
        "
        @click="format = f.id"
      >
        <span class="block text-base font-semibold text-foreground">{{ f.label }}</span>
        <span class="mt-1 block text-sm text-muted-foreground">{{ f.desc }}</span>
        <span v-if="f.proOnly && auth.plan === 'free'" class="mt-2 block text-xs text-warning-text">
          Pro 전용
        </span>
      </button>
    </div>

    <p v-if="auth.plan === 'free'" class="mt-4 rounded-md bg-[color-mix(in_oklab,var(--color-warning)_14%,white)] px-3 py-2 text-sm text-warning-text">
      무료 플랜은 PDF만 내보낼 수 있고 워터마크가 표시돼요.
      <RouterLink to="/pricing" class="font-medium underline">Pro 보기</RouterLink>
    </p>

    <p class="mt-4 text-sm text-muted-foreground">만든 파일은 7일간 다운로드할 수 있어요.</p>

    <template #footer>
      <Button variant="ghost" :disabled="state === 'working'" @click="emit('update:open', false)">
        닫기
      </Button>
      <a v-if="state === 'ready'" :href="downloadUrl" download>
        <Button>다운로드</Button>
      </a>
      <Button v-else :loading="state === 'working'" @click="start">
        {{ state === 'working' ? '만드는 중…' : '내보내기' }}
      </Button>
    </template>
  </Modal>
</template>
