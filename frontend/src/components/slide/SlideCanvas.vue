<script setup>
// 슬라이드 렌더러 1벌 (설계서 §12.1) — 에디터·발표·공유 뷰어·PDF 인쇄·썸네일·프리뷰가 전부 공유.
// 경계 규칙(디자인시스템 §2.2): 이 컴포넌트 트리 내부는 템플릿 토큰(--t-*)만 사용한다. 앱 토큰 참조 금지.
import { ref, computed, onMounted, onUnmounted } from 'vue';
import BlockRenderer from './BlockRenderer.vue';

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

const props = defineProps({
  template: { type: Object, required: true }, // template.json 전체 정의
  slide: { type: Object, required: true }, // { layout, blocks, notes? }
  interactive: { type: Boolean, default: false }, // 에디터에서 블록 선택 허용 (S08)
});

const emit = defineEmits(['block-click']);

const wrapper = ref(null);
const scale = ref(0);
let observer;

onMounted(() => {
  if (!wrapper.value) return;
  // 초기값 즉시 계산 — PDF/썸네일 캡처가 첫 프레임을 찍어도 빈 화면이 되지 않게 (S10 연결)
  scale.value = wrapper.value.clientWidth / LOGICAL_W;
  observer = new ResizeObserver(([entry]) => {
    scale.value = entry.contentRect.width / LOGICAL_W;
  });
  observer.observe(wrapper.value);
});
onUnmounted(() => observer?.disconnect());

const layoutDef = computed(() => props.template.layouts[props.slide.layout] ?? null);

// 템플릿 토큰 스코프 주입 — 웹 렌더와 PPTX 내보내기가 같은 값을 공유한다 (§6.2 ①)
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

// 슬롯 순서대로 블록 매핑 (§5 규칙: 블록은 슬롯 순서대로 채워진다)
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

function tokenColor(name) {
  return `var(--t-${name})`;
}

// 장식 도형 스타일. frame은 채우지 않고 테두리만 그린다 — 인용·강조 구획용.
// opacity는 요소 전체에 걸어 PPTX의 도형 투명도와 같은 결과를 낸다.
function decorStyle(d) {
  const base = {
    position: 'absolute',
    left: px(d.x, LOGICAL_W),
    top: px(d.y, LOGICAL_H),
    width: px(d.w, LOGICAL_W),
    height: px(d.h, LOGICAL_H),
    opacity: d.opacity ?? 1,
    borderRadius: d.kind === 'circle' ? '9999px' : `${d.radius ?? 2}px`,
  };
  return d.kind === 'frame'
    ? { ...base, border: `2px solid ${tokenColor(d.color)}` }
    : { ...base, background: tokenColor(d.color) };
}
</script>

<template>
  <div ref="wrapper" class="slide-canvas-wrapper" :style="{ aspectRatio: '16 / 9' }">
    <div
      class="slide-canvas"
      :style="{
        ...scopeStyle,
        width: `${LOGICAL_W}px`,
        height: `${LOGICAL_H}px`,
        transform: `scale(${scale})`,
        background: 'var(--t-bg)',
        fontFamily: 'var(--t-font-body)',
      }"
    >
      <template v-if="layoutDef">
        <!-- decor — bar/circle은 채움, frame은 외곽선만 (templates/README.md) -->
        <div
          v-for="(d, i) in layoutDef.decor ?? []"
          :key="`decor-${i}`"
          :style="decorStyle(d)"
          aria-hidden="true"
        />
        <!-- 슬롯 블록 -->
        <BlockRenderer
          v-for="p in placed"
          :key="p.index"
          :block="p.block"
          :box="p.box"
          :slot-type="p.slot.type"
          :logical-w="LOGICAL_W"
          :logical-h="LOGICAL_H"
          :interactive="interactive"
          @click="interactive && emit('block-click', { index: p.index, slot: p.slot })"
        />
      </template>
      <div
        v-else
        :style="{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--t-muted)',
          fontSize: '24px',
        }"
      >
        알 수 없는 레이아웃: {{ slide.layout }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.slide-canvas-wrapper {
  position: relative;
  width: 100%;
  overflow: hidden;
}
.slide-canvas {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: top left;
  overflow: hidden;
}
</style>
