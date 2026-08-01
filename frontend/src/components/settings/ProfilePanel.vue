<script setup>
// 프로필 + 위험 영역 (디자인시스템 §12.8) — 탈퇴는 최하단 분리 + destructive + 확인 모달(sm).
import { ref, computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import Card from '@/components/ui/Card.vue';
import Input from '@/components/ui/Input.vue';
import Button from '@/components/ui/Button.vue';
import Modal from '@/components/ui/Modal.vue';
import { useAuthStore } from '@/stores/auth.js';
import { api, ApiError } from '@/api/client.js';

const auth = useAuthStore();
const router = useRouter();

const name = ref(auth.user?.name ?? '');
const saving = ref(false);
const withdrawOpen = ref(false);
const withdrawing = ref(false);
const confirmText = ref('');

const CONFIRM_WORD = '탈퇴';
const dirty = computed(() => name.value.trim() !== (auth.user?.name ?? ''));
const day = (v) => new Date(v).toLocaleDateString('ko-KR');

// 최초 진입 시 me가 아직 없을 수 있다
watch(
  () => auth.user?.name,
  (value) => {
    if (!dirty.value) name.value = value ?? '';
  }
);

const PROVIDER = { email: '이메일', google: 'Google', kakao: '카카오', naver: '네이버' };

async function save() {
  saving.value = true;
  try {
    await api('/api/me', { method: 'PATCH', body: { name: name.value.trim() } });
    await auth.loadMe();
    toast('프로필을 저장했어요');
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '저장하지 못했어요');
  } finally {
    saving.value = false;
  }
}

async function withdraw() {
  withdrawing.value = true;
  try {
    await api('/api/me', { method: 'DELETE' });
    await auth.loadMe();
    withdrawOpen.value = false;
    confirmText.value = '';
    toast('탈퇴가 접수됐어요. 30일 안에는 언제든 취소할 수 있어요.');
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '처리하지 못했어요');
  } finally {
    withdrawing.value = false;
  }
}

async function cancelWithdrawal() {
  try {
    await api('/api/me/restore', { method: 'POST', body: {} });
    await auth.loadMe();
    toast('탈퇴를 취소했어요. 계속 이용하실 수 있어요.');
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '처리하지 못했어요');
  }
}

async function logout() {
  await auth.logout();
  router.push('/');
}
</script>

<template>
  <section class="flex flex-col gap-5">
    <Card class="p-6">
      <h3 class="text-base font-semibold text-foreground">프로필</h3>
      <div class="mt-4 flex flex-col gap-4">
        <div>
          <label class="text-sm font-medium text-foreground" for="settings-email">이메일</label>
          <Input id="settings-email" :model-value="auth.user?.email ?? ''" class="mt-1.5" disabled />
          <p class="mt-1 text-xs text-muted-foreground">
            {{ PROVIDER[auth.user?.authProvider] ?? '이메일' }} 로그인 계정이에요. 이메일은 바꿀 수
            없어요.
          </p>
        </div>
        <div>
          <label class="text-sm font-medium text-foreground" for="settings-name">이름</label>
          <Input
            id="settings-name"
            v-model="name"
            class="mt-1.5"
            placeholder="표시할 이름 (선택)"
            maxlength="40"
          />
        </div>
        <div class="flex justify-end">
          <Button :disabled="!dirty" :loading="saving" @click="save">저장</Button>
        </div>
      </div>
    </Card>

    <Card class="flex flex-wrap items-center justify-between gap-3 p-6">
      <div>
        <h3 class="text-base font-semibold text-foreground">로그아웃</h3>
        <p class="mt-1 text-sm text-muted-foreground">이 브라우저에서 로그아웃해요.</p>
      </div>
      <Button variant="secondary" @click="logout">로그아웃</Button>
    </Card>

    <!-- 위험 영역 (§12.8 최하단 분리) -->
    <div class="mt-6 rounded-lg border border-[color-mix(in_oklab,var(--color-danger)_35%,white)] p-6">
      <h3 class="text-base font-semibold text-danger-text">회원 탈퇴</h3>

      <template v-if="auth.me?.withdrawal">
        <p class="mt-1 text-sm text-muted-foreground tabular-nums">
          {{ day(auth.me.withdrawal.purgeAt) }}에 계정과 모든 문서가 완전히 삭제돼요. 그 전까지는
          언제든 취소할 수 있어요.
        </p>
        <Button class="mt-4" @click="cancelWithdrawal">탈퇴 취소</Button>
      </template>

      <template v-else>
        <p class="mt-1 text-sm text-muted-foreground">
          탈퇴하면 30일 뒤에 계정과 만든 문서가 모두 삭제돼요. 그 전에는 다시 로그인해서 취소할 수
          있어요.
        </p>
        <Button variant="destructive" class="mt-4" @click="withdrawOpen = true">회원 탈퇴</Button>
      </template>
    </div>

    <!-- 확인 모달 (§8.5 sm — 복구 불가 액션) -->
    <Modal
      :open="withdrawOpen"
      title="정말 탈퇴하시겠어요?"
      size="sm"
      @update:open="withdrawOpen = $event"
    >
      <p class="text-sm text-muted-foreground">
        30일 뒤에 계정·문서·크레딧이 모두 삭제되고 되돌릴 수 없어요. 구독 중이라면 해지도 함께
        예약돼요.
      </p>
      <label class="mt-4 block text-sm font-medium text-foreground" for="withdraw-confirm">
        확인을 위해 <strong>{{ CONFIRM_WORD }}</strong>를 입력해 주세요
      </label>
      <Input id="withdraw-confirm" v-model="confirmText" class="mt-1.5" :placeholder="CONFIRM_WORD" />
      <template #footer>
        <Button variant="ghost" @click="withdrawOpen = false">취소</Button>
        <Button
          variant="destructive"
          :disabled="confirmText.trim() !== CONFIRM_WORD"
          :loading="withdrawing"
          @click="withdraw"
        >
          탈퇴하기
        </Button>
      </template>
    </Modal>
  </section>
</template>
