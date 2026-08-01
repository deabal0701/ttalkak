<script setup>
// 운영자 (디자인시스템 §12.9) — 밀도 우선 13px, 테이블 중심, 브랜드 장식 없음.
// 마케팅 품질이 필요 없는 화면이므로 셸도 쓰지 않고 자체 크롬으로 폭을 넓게 쓴다.
import { ref, computed, onMounted, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import Button from '@/components/ui/Button.vue';
import Input from '@/components/ui/Input.vue';
import Modal from '@/components/ui/Modal.vue';
import Skeleton from '@/components/ui/Skeleton.vue';
import { api, ApiError } from '@/api/client.js';
import { useAuthStore } from '@/stores/auth.js';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const TABS = [
  { id: 'overview', label: '지표' },
  { id: 'users', label: '사용자' },
  { id: 'jobs', label: '잡 로그' },
  { id: 'templates', label: '템플릿' },
  { id: 'assets', label: '자산' },
];

const tab = computed(() => (TABS.some((t) => t.id === route.params.tab) ? route.params.tab : 'overview'));

const loading = ref(true);
const metrics = ref(null);
const users = ref({ total: 0, users: [] });
const jobs = ref({ total: 0, jobs: [] });
const templates = ref([]);
const assets = ref({ total: 0, assets: [] });

const userQuery = ref('');
const jobStatus = ref('');
const adjust = ref({ open: false, user: null, delta: '', note: '' });
const working = ref(false);

const won = (v) => `${Number(v ?? 0).toLocaleString('ko-KR')}원`;
const num = (v) => Number(v ?? 0).toLocaleString('ko-KR');
const dt = (v) =>
  v
    ? new Date(v).toLocaleString('ko-KR', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';

const STATUS_CLASS = {
  succeeded: 'text-success-text',
  failed: 'text-danger-text',
  running: 'text-warning-text',
  queued: 'text-muted-foreground',
};

async function loadTab() {
  loading.value = true;
  try {
    if (tab.value === 'overview') metrics.value = await api('/api/admin/metrics?days=30');
    else if (tab.value === 'users')
      users.value = await api(`/api/admin/users?q=${encodeURIComponent(userQuery.value)}`);
    else if (tab.value === 'jobs')
      jobs.value = await api(`/api/admin/jobs${jobStatus.value ? `?status=${jobStatus.value}` : ''}`);
    else if (tab.value === 'templates')
      templates.value = (await api('/api/admin/templates')).templates;
    else assets.value = await api('/api/admin/assets');
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '불러오지 못했어요');
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  if (!auth.loaded) await auth.loadMe();
  await loadTab();
});
watch(tab, loadTab);

async function submitAdjust() {
  const delta = Number(adjust.value.delta);
  if (!Number.isInteger(delta) || delta === 0) {
    toast.error('0이 아닌 정수를 입력해 주세요');
    return;
  }
  working.value = true;
  try {
    const data = await api(`/api/admin/users/${adjust.value.user.id}/credits`, {
      method: 'POST',
      body: { delta, note: adjust.value.note },
    });
    toast(`크레딧을 조정했어요 (잔액 ${num(data.balance)})`);
    adjust.value = { open: false, user: null, delta: '', note: '' };
    await loadTab();
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '조정하지 못했어요');
  } finally {
    working.value = false;
  }
}

async function toggleTemplate(t) {
  try {
    await api(`/api/admin/templates/${t.id}/enabled`, {
      method: 'POST',
      body: { enabled: !t.enabled },
    });
    await loadTab();
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '변경하지 못했어요');
  }
}

async function toggleAsset(a) {
  try {
    await api(`/api/admin/assets/${a.id}/enabled`, {
      method: 'POST',
      body: { enabled: !a.enabled },
    });
    await loadTab();
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : '변경하지 못했어요');
  }
}
</script>

<template>
  <!-- 밀도 우선: 기본 13px (§12.9) -->
  <div class="min-h-screen bg-background text-[13px]">
    <header class="flex h-12 items-center justify-between border-b border-border px-4">
      <div class="flex items-center gap-4">
        <RouterLink to="/dashboard" class="font-semibold text-foreground">딸깍 운영</RouterLink>
        <nav class="flex items-center gap-1">
          <button
            v-for="t in TABS"
            :key="t.id"
            type="button"
            :class="
              cn(
                'rounded-sm px-2.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring',
                tab === t.id ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'
              )
            "
            @click="router.push(`/admin/${t.id}`)"
          >
            {{ t.label }}
          </button>
        </nav>
      </div>
      <span class="text-muted-foreground">{{ auth.user?.email }}</span>
    </header>

    <main class="p-4">
      <Skeleton v-if="loading" class="h-64" />

      <!-- 지표 -->
      <section v-else-if="tab === 'overview' && metrics" class="flex flex-col gap-4">
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div
            v-for="card in [
              { label: `가입 (최근 ${metrics.periodDays}일)`, value: num(metrics.users.new), sub: `전체 ${num(metrics.users.total)}` },
              { label: '문서', value: num(metrics.decks), sub: `탈퇴 예정 ${num(metrics.users.withdrawing)}명` },
              { label: `생성 (최근 ${metrics.periodDays}일)`, value: num(metrics.jobs.recent), sub: `전체 ${num(metrics.jobs.total)}` },
              { label: '생성 성공률', value: metrics.jobs.successRate === null ? '-' : `${metrics.jobs.successRate}%`, sub: `최근 ${metrics.jobs.recentSuccessRate ?? '-'}%` },
              { label: `매출 (최근 ${metrics.periodDays}일)`, value: won(metrics.revenue.recentWon), sub: `${num(metrics.revenue.recentCount)}건` },
              { label: '누적 매출', value: won(metrics.revenue.totalWon), sub: '결제 완료 기준' },
              { label: '구독 active', value: num(metrics.subscriptions.active), sub: `결제실패 ${num(metrics.subscriptions.pastDue)} · 해지예정 ${num(metrics.subscriptions.canceled)}` },
              { label: '토큰 사용', value: num(metrics.tokens.in + metrics.tokens.out), sub: `in ${num(metrics.tokens.in)} / out ${num(metrics.tokens.out)}` },
            ]"
            :key="card.label"
            class="rounded-md border border-border p-3"
          >
            <p class="text-muted-foreground">{{ card.label }}</p>
            <p class="mt-1 text-xl font-semibold text-foreground tabular-nums">{{ card.value }}</p>
            <p class="mt-0.5 text-xs text-muted-foreground tabular-nums">{{ card.sub }}</p>
          </div>
        </div>

        <div
          v-if="metrics.jobs.failedToday > 0 || metrics.jobs.running > 0"
          class="rounded-md border border-border p-3"
        >
          <p class="text-foreground">
            처리 중 <strong class="tabular-nums">{{ num(metrics.jobs.running) }}</strong>건 ·
            <span :class="metrics.jobs.failedToday > 0 ? 'text-danger-text' : ''">
              최근 24시간 실패 <strong class="tabular-nums">{{ num(metrics.jobs.failedToday) }}</strong>건
            </span>
          </p>
        </div>
      </section>

      <!-- 사용자 -->
      <section v-else-if="tab === 'users'" class="flex flex-col gap-3">
        <form class="flex items-center gap-2" @submit.prevent="loadTab">
          <Input v-model="userQuery" placeholder="이메일 검색" class="h-8 w-64 text-[13px]" />
          <Button size="sm" variant="secondary" type="submit">검색</Button>
          <span class="text-muted-foreground tabular-nums">총 {{ num(users.total) }}명</span>
        </form>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b border-border text-left text-muted-foreground">
                <th class="py-1.5 pr-3 font-medium">이메일</th>
                <th class="py-1.5 pr-3 font-medium">플랜</th>
                <th class="py-1.5 pr-3 text-right font-medium">크레딧</th>
                <th class="py-1.5 pr-3 text-right font-medium">문서</th>
                <th class="py-1.5 pr-3 font-medium">가입</th>
                <th class="py-1.5 pr-3 font-medium">상태</th>
                <th class="py-1.5 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="u in users.users" :key="u.id" class="border-b border-border last:border-0">
                <td class="py-1.5 pr-3 text-foreground">
                  {{ u.email }}
                  <span v-if="u.role === 'admin'" class="ml-1 text-primary">(admin)</span>
                </td>
                <td class="py-1.5 pr-3 text-muted-foreground">
                  {{ u.planCode }}<span v-if="u.subscriptionStatus"> · {{ u.subscriptionStatus }}</span>
                </td>
                <td class="py-1.5 pr-3 text-right text-foreground tabular-nums">{{ num(u.credits) }}</td>
                <td class="py-1.5 pr-3 text-right text-muted-foreground tabular-nums">{{ num(u.deckCount) }}</td>
                <td class="py-1.5 pr-3 text-muted-foreground tabular-nums">{{ dt(u.createdAt) }}</td>
                <td class="py-1.5 pr-3">
                  <span v-if="u.deletedAt" class="text-danger-text">탈퇴 예정</span>
                  <span v-else class="text-muted-foreground">-</span>
                </td>
                <td class="py-1.5 text-right">
                  <Button
                    size="sm"
                    variant="secondary"
                    class="h-6 px-2 text-xs"
                    @click="adjust = { open: true, user: u, delta: '', note: '' }"
                  >
                    크레딧 조정
                  </Button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 잡 로그 -->
      <section v-else-if="tab === 'jobs'" class="flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <select
            v-model="jobStatus"
            class="h-8 rounded-md border border-input bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            @change="loadTab"
          >
            <option value="">전체</option>
            <option value="failed">failed</option>
            <option value="succeeded">succeeded</option>
            <option value="running">running</option>
            <option value="queued">queued</option>
          </select>
          <span class="text-muted-foreground tabular-nums">총 {{ num(jobs.total) }}건</span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b border-border text-left text-muted-foreground">
                <th class="py-1.5 pr-3 font-medium">시각</th>
                <th class="py-1.5 pr-3 font-medium">유형</th>
                <th class="py-1.5 pr-3 font-medium">상태</th>
                <th class="py-1.5 pr-3 font-medium">사용자</th>
                <th class="py-1.5 pr-3 font-medium">모델</th>
                <th class="py-1.5 pr-3 text-right font-medium">토큰</th>
                <th class="py-1.5 pr-3 text-right font-medium">✦</th>
                <th class="py-1.5 font-medium">오류</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="j in jobs.jobs" :key="j.id" class="border-b border-border last:border-0">
                <td class="whitespace-nowrap py-1.5 pr-3 text-muted-foreground tabular-nums">{{ dt(j.createdAt) }}</td>
                <td class="py-1.5 pr-3 text-foreground">{{ j.type }}</td>
                <td class="py-1.5 pr-3" :class="STATUS_CLASS[j.status]">{{ j.status }}</td>
                <td class="py-1.5 pr-3 text-muted-foreground">{{ j.email ?? '-' }}</td>
                <td class="py-1.5 pr-3 text-muted-foreground">{{ j.model ?? '-' }}</td>
                <td class="py-1.5 pr-3 text-right text-muted-foreground tabular-nums">
                  {{ num(j.tokensIn + j.tokensOut) }}
                </td>
                <td class="py-1.5 pr-3 text-right text-muted-foreground tabular-nums">{{ j.creditsCharged }}</td>
                <td class="max-w-[280px] truncate py-1.5 text-danger-text" :title="j.error ?? ''">
                  {{ j.error ?? '' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 템플릿 -->
      <section v-else-if="tab === 'templates'" class="flex flex-col gap-3">
        <p class="text-muted-foreground">
          끄면 갤러리·생성에서 즉시 빠집니다. 정의 파일은 바뀌지 않고 서버 데이터에만 기록돼요.
        </p>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b border-border text-left text-muted-foreground">
                <th class="py-1.5 pr-3 font-medium">ID</th>
                <th class="py-1.5 pr-3 font-medium">이름</th>
                <th class="py-1.5 pr-3 font-medium">카테고리</th>
                <th class="py-1.5 pr-3 text-right font-medium">레이아웃</th>
                <th class="py-1.5 pr-3 font-medium">노출</th>
                <th class="py-1.5 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in templates" :key="t.id" class="border-b border-border last:border-0">
                <td class="py-1.5 pr-3 text-muted-foreground">{{ t.id }}</td>
                <td class="py-1.5 pr-3 text-foreground">{{ t.name }}</td>
                <td class="py-1.5 pr-3 text-muted-foreground">{{ t.category }}</td>
                <td class="py-1.5 pr-3 text-right text-muted-foreground tabular-nums">{{ t.layoutCount }}</td>
                <td class="py-1.5 pr-3" :class="t.enabled ? 'text-success-text' : 'text-muted-foreground'">
                  {{ t.enabled ? '노출' : '숨김' }}
                  <span v-if="t.overridden" class="text-xs text-warning-text">(운영자 설정)</span>
                </td>
                <td class="py-1.5 text-right">
                  <Button size="sm" variant="secondary" class="h-6 px-2 text-xs" @click="toggleTemplate(t)">
                    {{ t.enabled ? '숨기기' : '노출하기' }}
                  </Button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 자산 -->
      <section v-else class="flex flex-col gap-3">
        <span class="text-muted-foreground tabular-nums">총 {{ num(assets.total) }}건</span>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b border-border text-left text-muted-foreground">
                <th class="py-1.5 pr-3 font-medium">종류</th>
                <th class="py-1.5 pr-3 font-medium">경로</th>
                <th class="py-1.5 pr-3 font-medium">카테고리</th>
                <th class="py-1.5 pr-3 font-medium">라이선스</th>
                <th class="py-1.5 pr-3 font-medium">상태</th>
                <th class="py-1.5 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in assets.assets" :key="a.id" class="border-b border-border last:border-0">
                <td class="py-1.5 pr-3 text-muted-foreground">{{ a.kind }}</td>
                <td class="max-w-[320px] truncate py-1.5 pr-3 text-foreground" :title="a.filePath">
                  {{ a.filePath }}
                </td>
                <td class="py-1.5 pr-3 text-muted-foreground">{{ a.category }}</td>
                <td class="py-1.5 pr-3 text-muted-foreground">{{ a.license }}</td>
                <td class="py-1.5 pr-3" :class="a.enabled ? 'text-success-text' : 'text-muted-foreground'">
                  {{ a.enabled ? '사용' : '중지' }}
                </td>
                <td class="py-1.5 text-right">
                  <Button size="sm" variant="secondary" class="h-6 px-2 text-xs" @click="toggleAsset(a)">
                    {{ a.enabled ? '중지' : '사용' }}
                  </Button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>

    <!-- 크레딧 수동 조정 (§8.5 sm) -->
    <Modal
      :open="adjust.open"
      title="크레딧 수동 조정"
      size="sm"
      @update:open="adjust.open = $event"
    >
      <p class="text-sm text-muted-foreground">
        {{ adjust.user?.email }} · 현재 {{ num(adjust.user?.credits) }}크레딧
      </p>
      <label class="mt-4 block text-sm font-medium text-foreground" for="adjust-delta">
        증감 (음수는 차감)
      </label>
      <Input id="adjust-delta" v-model="adjust.delta" class="mt-1.5" placeholder="예: 100 또는 -50" />
      <label class="mt-3 block text-sm font-medium text-foreground" for="adjust-note">사유</label>
      <Input id="adjust-note" v-model="adjust.note" class="mt-1.5" placeholder="예: 장애 보상" />
      <p class="mt-2 text-xs text-muted-foreground">원장에 `admin` 사유로 기록되고 감사 로그가 남아요.</p>
      <template #footer>
        <Button variant="ghost" @click="adjust.open = false">취소</Button>
        <Button :loading="working" @click="submitAdjust">조정</Button>
      </template>
    </Modal>
  </div>
</template>
