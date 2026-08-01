<script setup>
// 이미지 교체 (디자인시스템 §12.4 우 패널) — 라이브러리 검색 + 업로드.
// Popover vs 모달 기준(§8.5): 맥락 유지 + 즉시 선택이므로 인라인 패널로 둔다.
import { ref, watch, onMounted } from 'vue';
import { toast } from 'vue-sonner';
import { api } from '@/api/client.js';
import { useDeckStore } from '@/stores/deck.js';
import Input from '@/components/ui/Input.vue';
import Button from '@/components/ui/Button.vue';
import { cn } from '@/lib/utils.js';

const props = defineProps({
  blockIndex: { type: Number, required: true },
  block: { type: Object, required: true },
});

const deck = useDeckStore();
const query = ref('');
const results = ref([]);
const loading = ref(false);
const uploading = ref(false);
const fileInput = ref(null);
let debounceTimer;

async function search() {
  loading.value = true;
  try {
    const data = await api('/api/assets/search', {
      method: 'POST',
      body: {
        query: query.value,
        kind: props.block.type === 'icon' ? 'icon' : undefined,
        limit: 24,
      },
    });
    results.value = data.assets;
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  // 현재 블록 태그로 첫 검색 — 사용자가 타이핑하지 않아도 관련 후보를 보여준다
  query.value = (props.block.tags ?? []).slice(0, 2).join(' ');
  search();
});

watch(query, () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(search, 300);
});

function pick(asset) {
  deck.replaceImage(props.blockIndex, asset);
  toast('이미지를 교체했어요');
}

async function upload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  uploading.value = true;
  try {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/assets/upload', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '업로드에 실패했습니다');
    deck.replaceImage(props.blockIndex, { id: json.data.id, src: json.data.src, source: 'upload' });
    toast('업로드한 이미지로 교체했어요');
  } catch (err) {
    toast.error(err.message);
  } finally {
    uploading.value = false;
    if (fileInput.value) fileInput.value.value = '';
  }
}
</script>

<template>
  <section>
    <h3 class="text-sm font-semibold text-foreground">🖼 이미지 교체</h3>
    <Input v-model="query" placeholder="영문 키워드로 검색 (growth, team…)" class="mt-2 text-sm" />

    <div v-if="loading" class="mt-3 text-sm text-muted-foreground">검색 중…</div>
    <div v-else-if="results.length === 0" class="mt-3 text-sm text-muted-foreground">
      검색 결과가 없어요. 다른 키워드를 시도해 보세요.
    </div>
    <div v-else class="mt-3 grid grid-cols-3 gap-2">
      <button
        v-for="asset in results"
        :key="asset.id"
        type="button"
        :class="
          cn(
            'aspect-square overflow-hidden rounded-md border bg-muted p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring',
            block.assetId === asset.id ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-ring'
          )
        "
        :title="asset.tags.join(', ')"
        @click="pick(asset)"
      >
        <img :src="asset.src" :alt="asset.tags.join(' ')" class="size-full object-contain" />
      </button>
    </div>

    <div class="mt-4">
      <input
        ref="fileInput"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        class="hidden"
        @change="upload"
      />
      <Button variant="secondary" size="sm" class="w-full" :loading="uploading" @click="fileInput?.click()">
        내 이미지 업로드
      </Button>
      <p class="mt-1 text-xs text-muted-foreground">PNG·JPG·WebP·GIF, 최대 20MB</p>
    </div>
  </section>
</template>
