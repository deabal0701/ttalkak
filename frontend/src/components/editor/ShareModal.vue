<script setup>
// 공유 모달 (디자인시스템 §8.5 md) — 링크 input + 복사, 공개/비밀번호(RadioGroup), 만료 설정
import { ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Modal from '@/components/ui/Modal.vue';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import { api } from '@/api/client.js';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  open: { type: Boolean, default: false },
  deckId: { type: String, required: true },
});
const emit = defineEmits(['update:open']);

const link = ref(null);
const visibility = ref('public');
const password = ref('');
const expiresInDays = ref(null);
const saving = ref(false);
const loading = ref(false);

const EXPIRY_OPTIONS = [
  { value: null, label: '무기한' },
  { value: 7, label: '7일' },
  { value: 30, label: '30일' },
];

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    loading.value = true;
    password.value = '';
    try {
      const data = await api(`/api/decks/${props.deckId}/share`);
      link.value = data.link;
      if (data.link) {
        visibility.value = data.link.visibility;
        expiresInDays.value = null;
      }
    } catch {
      link.value = null;
    } finally {
      loading.value = false;
    }
  }
);

async function save() {
  if (visibility.value === 'password' && !link.value && password.value.length < 4) {
    toast.error('비밀번호는 4자 이상이어야 해요');
    return;
  }
  saving.value = true;
  try {
    const data = await api(`/api/decks/${props.deckId}/share`, {
      method: 'POST',
      body: {
        visibility: visibility.value,
        ...(password.value ? { password: password.value } : {}),
        expiresInDays: expiresInDays.value,
      },
    });
    link.value = data;
    password.value = '';
    toast('공유 링크를 저장했어요');
  } catch (err) {
    toast.error(err.message ?? '저장에 실패했어요');
  } finally {
    saving.value = false;
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(link.value.url);
    toast('링크를 복사했어요');
  } catch {
    toast.error('복사에 실패했어요. 주소를 직접 선택해 주세요.');
  }
}

async function revoke() {
  await api(`/api/decks/${props.deckId}/share`, { method: 'DELETE' });
  link.value = null;
  visibility.value = 'public';
  toast('공유를 해제했어요');
}
</script>

<template>
  <Modal :open="open" title="공유" size="md" @update:open="emit('update:open', $event)">
    <div v-if="loading" class="text-sm text-muted-foreground">불러오는 중…</div>
    <template v-else>
      <div v-if="link" class="flex gap-2">
        <Input :model-value="link.url" readonly class="flex-1 text-sm" aria-label="공유 링크" />
        <Button variant="secondary" @click="copy">복사</Button>
      </div>
      <p v-else class="text-sm text-muted-foreground">
        아직 공유되지 않은 문서예요. 아래 설정으로 링크를 만들 수 있습니다.
      </p>

      <fieldset class="mt-5">
        <legend class="text-sm font-medium text-foreground">접근 권한</legend>
        <div class="mt-2 flex flex-col gap-2">
          <label
            v-for="opt in [
              { value: 'public', label: '링크가 있는 누구나', desc: '주소를 아는 사람은 볼 수 있어요' },
              { value: 'password', label: '비밀번호 필요', desc: '비밀번호를 입력해야 열립니다' },
            ]"
            :key="opt.value"
            :class="
              cn(
                'flex cursor-pointer items-start gap-3 rounded-md border p-3',
                visibility === opt.value ? 'border-primary bg-accent' : 'border-border'
              )
            "
          >
            <input v-model="visibility" type="radio" :value="opt.value" class="mt-1" />
            <span>
              <span class="block text-sm font-medium text-foreground">{{ opt.label }}</span>
              <span class="block text-xs text-muted-foreground">{{ opt.desc }}</span>
            </span>
          </label>
        </div>
      </fieldset>

      <div v-if="visibility === 'password'" class="mt-3">
        <Input
          v-model="password"
          type="password"
          :placeholder="link?.visibility === 'password' ? '변경하려면 새 비밀번호 입력' : '비밀번호 (4자 이상)'"
        />
      </div>

      <fieldset class="mt-5">
        <legend class="text-sm font-medium text-foreground">만료</legend>
        <div class="mt-2 flex gap-2">
          <button
            v-for="opt in EXPIRY_OPTIONS"
            :key="String(opt.value)"
            type="button"
            :class="
              cn(
                'rounded-full border px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                expiresInDays === opt.value
                  ? 'border-primary bg-accent text-accent-foreground'
                  : 'border-border text-muted-foreground hover:text-foreground'
              )
            "
            @click="expiresInDays = opt.value"
          >
            {{ opt.label }}
          </button>
        </div>
        <p v-if="link?.expiresAt" class="mt-2 text-xs text-muted-foreground">
          현재 만료: {{ new Date(link.expiresAt).toLocaleDateString('ko-KR') }}
        </p>
      </fieldset>
    </template>

    <template #footer>
      <Button v-if="link" variant="ghost" @click="revoke">공유 해제</Button>
      <Button variant="ghost" @click="emit('update:open', false)">닫기</Button>
      <Button :loading="saving" @click="save">{{ link ? '설정 저장' : '링크 만들기' }}</Button>
    </template>
  </Modal>
</template>
