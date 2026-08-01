<script setup>
// 결합형 입력 (디자인시스템 §12.1 ①·⑦ 공용): input 56px + primary "만들기" 한 덩어리
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import Button from '@/components/ui/Button.vue';

defineProps({
  presets: { type: Array, default: () => [] }, // 프리셋 칩 (히어로만)
});

const router = useRouter();
const topic = ref('');
const inputRef = ref(null);

function applyPreset(preset) {
  topic.value = preset;
  inputRef.value?.focus();
}

function submit() {
  const value = topic.value.trim();
  if (!value) {
    inputRef.value?.focus();
    return;
  }
  sessionStorage.setItem('ttalkak:draft-topic', value);
  router.push('/new');
}
</script>

<template>
  <div class="w-full max-w-[640px]">
    <form
      class="flex items-center gap-2 rounded-lg border border-input bg-background p-2 shadow-md focus-within:ring-2 focus-within:ring-ring"
      @submit.prevent="submit"
    >
      <input
        ref="inputRef"
        v-model="topic"
        type="text"
        class="h-10 flex-1 bg-transparent px-3 text-base text-foreground outline-none placeholder:text-muted-foreground"
        placeholder="예: 2027년 신제품 출시 전략 보고"
        aria-label="발표 주제"
      />
      <Button type="submit" size="lg">만들기 →</Button>
    </form>
    <div v-if="presets.length" class="mt-4 flex flex-wrap items-center justify-center gap-2">
      <button
        v-for="preset in presets"
        :key="preset"
        type="button"
        class="rounded-full border border-border bg-background px-3 py-1 text-sm text-muted-foreground transition-colors duration-120 hover:border-ring hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none"
        @click="applyPreset(preset)"
      >
        {{ preset }}
      </button>
    </div>
  </div>
</template>
