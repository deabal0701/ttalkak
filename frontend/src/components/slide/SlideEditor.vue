<script setup>
// 편집 가능한 슬라이드 캔버스 — SlideCanvas와 같은 렌더 규칙에 편집 레이어를 얹는다.
// 렌더러 1벌 원칙: 좌표·토큰 계산은 SlideCanvas와 동일한 규칙을 따르고, 여기서는 상호작용만 더한다.
import { ref, computed, onMounted, onUnmounted } from 'vue';
import BlockRenderer from './BlockRenderer.vue';
import { cn } from '@/lib/utils.js';

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

const props = defineProps({
  template: { type: Object, required: true },
  slide: { type: Object, required: true },
  selectedBlock: { type: Number, default: null },
});
const emit = defineEmits([
  'select-block',
  'edit-text',
  'edit-bullet',
  'bullet-enter',
  'bullet-remove',
  'bullet-indent',
]);

const wrapper = ref(null);
const scale = ref(0);
let observer;

onMounted(() => {
  if (!wrapper.value) return;
  scale.value = wrapper.value.clientWidth / LOGICAL_W;
  observer = new ResizeObserver(([entry]) => {
    scale.value = entry.contentRect.width / LOGICAL_W;
  });
  observer.observe(wrapper.value);
});
onUnmounted(() => observer?.disconnect());

const layoutDef = computed(() => props.template.layouts[props.slide.layout] ?? null);

const scopeStyle = computed(() => {
  const { colors, fonts } = props.template.tokens;
  return {
    '--t-bg': colors.bg,
    '--t-primary': colors.primary,
    '--t-accent': colors.accent,
    '--t-text': colors.text,
    '--t-muted': colors.muted,
    '--t-font-heading': `"${fonts.heading}", "Pretendard Variable", sans-serif`,
    '--t-font-body': `"${fonts.body}", "Pretendard Variable", sans-serif`,
  };
});

const placed = computed(() => {
  if (!layoutDef.value) return [];
  return layoutDef.value.slots.map((slot, i) => ({
    slot,
    box: layoutDef.value.boxes[slot.name],
    block: props.slide.blocks[i] ?? null,
    index: i,
  }));
});

function px(ratio, base) {
  return `${ratio * base}px`;
}
</script>

<template>
  <div ref="wrapper" class="editor-canvas-wrapper" style="aspect-ratio: 16 / 9">
    <div
      class="editor-canvas"
      :style="{
        ...scopeStyle,
        width: `${LOGICAL_W}px`,
        height: `${LOGICAL_H}px`,
        transform: `scale(${scale})`,
        background: 'var(--t-bg)',
        fontFamily: 'var(--t-font-body)',
      }"
      @click="emit('select-block', null)"
    >
      <template v-if="layoutDef">
        <div
          v-for="(d, i) in layoutDef.decor ?? []"
          :key="`decor-${i}`"
          :style="{
            position: 'absolute',
            left: px(d.x, LOGICAL_W),
            top: px(d.y, LOGICAL_H),
            width: px(d.w, LOGICAL_W),
            height: px(d.h, LOGICAL_H),
            background: `var(--t-${d.color})`,
            borderRadius: d.kind === 'circle' ? '9999px' : '2px',
          }"
          aria-hidden="true"
        />
        <!-- 블록 + 선택 아웃라인. 리사이즈 핸들 없음 — 크기는 레이아웃이 결정한다 (§12.4) -->
        <div
          v-for="p in placed"
          :key="p.index"
          :class="cn('block-shell', selectedBlock === p.index && 'is-selected')"
          :style="{
            position: 'absolute',
            left: px(p.box.x, LOGICAL_W),
            top: px(p.box.y, LOGICAL_H),
            width: px(p.box.w, LOGICAL_W),
            height: px(p.box.h, LOGICAL_H),
          }"
          @click.stop="emit('select-block', p.index)"
        >
          <BlockRenderer
            :block="p.block"
            :box="{ ...p.box, x: 0, y: 0, w: 1, h: 1 }"
            :slot-type="p.slot.type"
            :logical-w="p.box.w * LOGICAL_W"
            :logical-h="p.box.h * LOGICAL_H"
            editable
            @edit-text="emit('edit-text', { index: p.index, text: $event })"
            @edit-bullet="emit('edit-bullet', { block: p.index, ...$event })"
            @bullet-enter="emit('bullet-enter', { block: p.index, index: $event })"
            @bullet-remove="emit('bullet-remove', { block: p.index, index: $event })"
            @bullet-indent="emit('bullet-indent', { block: p.index, ...$event })"
          />
        </div>
      </template>
      <div v-else class="unknown-layout">알 수 없는 레이아웃: {{ slide.layout }}</div>
    </div>
  </div>
</template>

<style scoped>
.editor-canvas-wrapper {
  position: relative;
  width: 100%;
  overflow: hidden;
}
.editor-canvas {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: top left;
  overflow: hidden;
}
.block-shell {
  outline: 1px solid transparent;
  outline-offset: 4px;
  border-radius: 2px;
  transition: outline-color 120ms;
}
.block-shell:hover {
  outline-color: #c1d0ff; /* 앱 토큰이 아닌 고정값 — 캔버스 내부는 템플릿 토큰 지배 영역(§2.2) */
}
.block-shell.is-selected {
  outline: 2px solid #3e63dd;
}
.unknown-layout {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--t-muted);
  font-size: 24px;
}
</style>
