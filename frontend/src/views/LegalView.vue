<script setup>
// 이용약관 / 개인정보처리방침 (설계서 §4.1 — 법적 필수 페이지).
// 문안은 **법률 검토 전 초안**이다(개발주 작업 — docs/INTEGRATIONS.md). 다만 환불 조건·크레딧
// 소멸·보관 기간은 실제 동작(설계서 §11.6·§14)과 일치시켜 둔다 — 어긋나면 그대로 분쟁이 된다.
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import MarketingShell from '@/components/shell/MarketingShell.vue';
import { TERMS, PRIVACY } from '@/content/legal.js';

const route = useRoute();
const doc = computed(() => (route.path === '/privacy' ? PRIVACY : TERMS));
</script>

<template>
  <MarketingShell>
    <article class="mx-auto max-w-[720px] px-6 py-16">
      <h1 class="text-3xl font-bold text-foreground">{{ doc.title }}</h1>
      <p class="mt-2 text-sm text-muted-foreground tabular-nums">시행일 {{ doc.effectiveDate }}</p>

      <div
        role="note"
        class="mt-6 rounded-md bg-[color-mix(in_oklab,var(--color-warning)_14%,white)] p-4 text-sm text-warning-text"
      >
        본 문서는 <strong>법률 검토 전 초안</strong>입니다. 정식 출시 전 검토를 거쳐 확정본으로
        교체됩니다.
      </div>

      <section v-for="section in doc.sections" :key="section.heading" class="mt-10">
        <h2 class="text-lg font-semibold text-foreground">{{ section.heading }}</h2>
        <p
          v-for="(para, i) in section.body ?? []"
          :key="i"
          class="mt-3 text-base leading-relaxed text-muted-foreground"
        >
          {{ para }}
        </p>
        <ul v-if="section.items" class="mt-3 flex flex-col gap-2">
          <li
            v-for="item in section.items"
            :key="item"
            class="text-base leading-relaxed text-muted-foreground"
          >
            · {{ item }}
          </li>
        </ul>
      </section>

      <p class="mt-12 border-t border-border pt-6 text-sm text-muted-foreground">
        문의:
        <a class="text-primary underline underline-offset-2" href="mailto:hello@ttalkak.local">
          hello@ttalkak.local
        </a>
      </p>
    </article>
  </MarketingShell>
</template>
