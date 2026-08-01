<script setup>
// 설정 (디자인시스템 §12.8) — 좌측 세로 탭(모바일은 상단 가로 탭), 콘텐츠 폭 640.
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppShell from '@/components/shell/AppShell.vue';
import ProfilePanel from '@/components/settings/ProfilePanel.vue';
import SubscriptionPanel from '@/components/billing/SubscriptionPanel.vue';
import CreditLedger from '@/components/settings/CreditLedger.vue';
import { useAuthStore } from '@/stores/auth.js';
import { cn } from '@/lib/utils.js';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();

const TABS = [
  { id: 'profile', label: '프로필' },
  { id: 'billing', label: '구독·결제' },
  { id: 'credits', label: '크레딧 내역' },
];

const active = computed(() => (TABS.some((t) => t.id === route.params.tab) ? route.params.tab : 'profile'));

onMounted(() => {
  if (!auth.loaded) auth.loadMe();
});

function go(tab) {
  router.push(`/settings/${tab}`);
}
</script>

<template>
  <AppShell>
    <div class="mx-auto max-w-[880px] px-6 py-10">
      <h1 class="text-2xl font-bold text-foreground">설정</h1>

      <div class="mt-8 flex flex-col gap-6 md:flex-row md:gap-10">
        <!-- 세로 탭 (모바일은 가로) -->
        <nav
          class="flex shrink-0 gap-1 overflow-x-auto border-b border-border md:w-40 md:flex-col md:border-b-0"
          aria-label="설정 메뉴"
        >
          <button
            v-for="tab in TABS"
            :key="tab.id"
            type="button"
            :aria-current="active === tab.id ? 'page' : undefined"
            :class="
              cn(
                'whitespace-nowrap rounded-md px-3 py-2 text-left text-sm outline-none transition-colors duration-120',
                'focus-visible:ring-2 focus-visible:ring-ring',
                active === tab.id
                  ? 'bg-secondary font-medium text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )
            "
            @click="go(tab.id)"
          >
            {{ tab.label }}
          </button>
        </nav>

        <div class="min-w-0 flex-1 md:max-w-[640px]">
          <ProfilePanel v-if="active === 'profile'" />
          <SubscriptionPanel v-else-if="active === 'billing'" />
          <CreditLedger v-else />
        </div>
      </div>
    </div>
  </AppShell>
</template>
