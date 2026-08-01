<script setup>
// 생성 진행 패턴 (디자인시스템 §8.2) — SSE progress {stage, current, total, message} 시각화.
// 스피너 단독 사용 금지 원칙의 대체 컴포넌트.
import { computed } from 'vue';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  stages: { type: Array, required: true }, // ['아웃라인 구성', '본문 작성', ...]
  currentStage: { type: Number, required: true }, // 0-based
  current: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  message: { type: String, default: '' },
});

const percent = computed(() =>
  props.total > 0 ? Math.round((props.current / props.total) * 100) : 0
);
</script>

<template>
  <div class="flex w-full flex-col gap-3">
    <ol class="flex items-center gap-2 text-sm">
      <template v-for="(stage, i) in stages" :key="stage">
        <li
          :class="
            cn(
              'flex items-center gap-1.5',
              i < currentStage && 'text-success-text',
              i === currentStage && 'font-medium text-foreground',
              i > currentStage && 'text-muted-foreground'
            )
          "
        >
          <span
            v-if="i < currentStage"
            class="flex size-4 items-center justify-center rounded-full bg-success text-white"
            aria-hidden="true"
          >
            <svg class="size-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
              <path d="m5 13 4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
          <span
            v-else
            :class="
              cn(
                'size-2 rounded-full',
                i === currentStage ? 'animate-pulse bg-primary' : 'bg-slate-6'
              )
            "
            aria-hidden="true"
          />
          {{ stage }}
        </li>
        <li v-if="i < stages.length - 1" class="h-px w-4 bg-border" aria-hidden="true" />
      </template>
    </ol>
    <p v-if="message" class="text-sm text-muted-foreground tabular-nums">{{ message }}</p>
    <div class="h-1.5 w-full overflow-hidden rounded-full bg-secondary" role="progressbar" :aria-valuenow="percent">
      <div
        class="h-full rounded-full bg-primary transition-[width] duration-base"
        :style="{ width: `${percent}%` }"
      />
    </div>
  </div>
</template>
