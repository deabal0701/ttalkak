<script setup>
// 블록 렌더러 (설계서 §5 블록 8타입) — 템플릿 토큰(--t-*)만 사용, 앱 토큰 금지 (§2.2).
// 좌표는 비율 × 논리 픽셀. 텍스트 크기 = BASE_FONT × box.fontScale.
import { computed } from 'vue';
import EditableText from './EditableText.vue';

const BASE_FONT = 24; // 1280px 기준 본문 1.0 스케일

const props = defineProps({
  block: { type: Object, default: null },
  box: { type: Object, required: true },
  slotType: { type: String, required: true },
  logicalW: { type: Number, required: true },
  logicalH: { type: Number, required: true },
  interactive: { type: Boolean, default: false },
  editable: { type: Boolean, default: false }, // 에디터에서만 true (S08)
});

const emit = defineEmits(['edit-text', 'edit-bullet', 'bullet-enter', 'bullet-remove', 'bullet-indent']);

const fontSize = computed(() => BASE_FONT * (props.box.fontScale ?? 1));

// box.valign은 상자 안에서 내용을 위/가운데/아래로 민다.
// 표지처럼 상자를 크게 잡고 글을 아래에 붙이는 구성에 필요하다 — 없으면 좌표로 흉내내야 해서
// 글자 수가 달라질 때마다 위치가 틀어진다.
const VALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

const frameStyle = computed(() => ({
  position: 'absolute',
  left: `${props.box.x * props.logicalW}px`,
  top: `${props.box.y * props.logicalH}px`,
  width: `${props.box.w * props.logicalW}px`,
  height: `${props.box.h * props.logicalH}px`,
  overflow: 'hidden',
  textAlign: props.box.align ?? 'left',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: VALIGN[props.box.valign ?? 'top'],
  cursor: props.interactive ? 'pointer' : undefined,
}));

// 타입별 기본 색 — box.color가 있으면 우선 (템플릿 토큰 참조)
const textColor = computed(() => {
  if (props.box.color) return `var(--t-${props.box.color})`;
  switch (props.slotType) {
    case 'heading':
    case 'divider-title':
      return 'var(--t-primary)';
    case 'subheading':
      return 'var(--t-muted)';
    default:
      return 'var(--t-text)';
  }
});

const isHeadingLike = computed(() =>
  ['heading', 'divider-title'].includes(props.slotType)
);

const bulletVariant = computed(() => props.box.variant ?? 'list');
const gridCols = computed(() => {
  const n = props.block?.items?.length ?? 0;
  return n <= 4 ? 2 : 3;
});

// team-grid: "이름 — 역할" 관례를 이니셜 아바타 + 2줄로 푼다. 구분자가 없으면 한 줄 그대로.
function teamParts(text) {
  const [name, ...rest] = String(text ?? '').split(/\s*[—–-]\s*/);
  return { name: name || String(text ?? ''), role: rest.join(' — '), initial: (name || '?').trim().charAt(0) };
}

// process 변형 — 단계가 진행될수록 primary→accent로 옮겨가 흐름의 방향을 색으로도 보여준다
function stepColor(i, total) {
  const t = total > 1 ? Math.round((i / (total - 1)) * 100) : 0;
  return `color-mix(in oklab, var(--t-accent) ${t}%, var(--t-primary))`;
}

/**
 * stack 변형 — level 0 항목이 계층 이름, 뒤따르는 level 1 항목이 그 계층의 구성요소.
 * 시스템 구성도를 블록 8타입을 늘리지 않고 bullets 데이터로 표현하기 위한 규약이다.
 */
const stackLayers = computed(() => {
  const layers = [];
  for (const item of props.block?.items ?? []) {
    if ((item.level ?? 0) === 0 || layers.length === 0) {
      layers.push({ title: item.text, parts: [] });
    } else {
      layers[layers.length - 1].parts.push(item.text);
    }
  }
  return layers;
});
</script>

<template>
  <div :style="frameStyle">
    <!-- 텍스트 계열 -->
    <div
      v-if="['heading', 'subheading', 'paragraph', 'divider-title'].includes(slotType)"
      :style="{
        fontFamily: isHeadingLike ? 'var(--t-font-heading)' : 'var(--t-font-body)',
        fontWeight: isHeadingLike ? 700 : slotType === 'subheading' ? 500 : 400,
        fontSize: `${fontSize}px`,
        lineHeight: isHeadingLike ? 1.25 : 1.5,
        color: textColor,
        wordBreak: 'keep-all',
        overflowWrap: 'anywhere',
      }"
    >
      <EditableText
        v-if="editable"
        :model-value="block?.text ?? ''"
        :multiline="slotType === 'paragraph'"
        @update:model-value="emit('edit-text', $event)"
      />
      <template v-else>{{ block?.text ?? '' }}</template>
    </div>

    <!-- 불릿 (list | timeline | grid variant — templates/README.md) -->
    <template v-else-if="slotType === 'bullets'">
      <ul
        v-if="bulletVariant === 'list'"
        :style="{ display: 'flex', flexDirection: 'column', gap: `${fontSize * 0.55}px` }"
      >
        <li
          v-for="(item, i) in block?.items ?? []"
          :key="i"
          :style="{
            display: 'flex',
            gap: `${fontSize * 0.5}px`,
            paddingLeft: `${(item.level ?? 0) * fontSize * 1.2}px`,
            fontSize: `${fontSize * ((item.level ?? 0) > 0 ? 0.88 : 1)}px`,
            lineHeight: 1.45,
            color: (item.level ?? 0) > 0 ? 'var(--t-muted)' : 'var(--t-text)',
            wordBreak: 'keep-all',
          }"
        >
          <span
            :style="{
              flexShrink: 0,
              width: `${fontSize * 0.3}px`,
              height: `${fontSize * 0.3}px`,
              borderRadius: (item.level ?? 0) > 0 ? '9999px' : '2px',
              background: (item.level ?? 0) > 0 ? 'var(--t-muted)' : 'var(--t-accent)',
              marginTop: `${fontSize * 0.5}px`,
            }"
            aria-hidden="true"
          />
          <EditableText
            v-if="editable"
            :model-value="item.text"
            style="flex: 1"
            @update:model-value="emit('edit-bullet', { index: i, text: $event })"
            @enter="emit('bullet-enter', i)"
            @backspace-empty="emit('bullet-remove', i)"
            @tab="emit('bullet-indent', { index: i, delta: $event.shift ? -1 : 1 })"
          />
          <span v-else>{{ item.text }}</span>
        </li>
      </ul>

      <!-- 가로 축 타임라인 — 축선 위에 번호 노드, 아래에 단계 텍스트 (maxItems 5 전제) -->
      <ol
        v-else-if="bulletVariant === 'timeline'"
        :style="{ position: 'relative', display: 'flex', height: '100%' }"
      >
        <span
          :style="{
            position: 'absolute',
            left: '5%',
            right: '5%',
            top: `calc(24% + ${fontSize * 0.8}px)`,
            height: '2.5px',
            background: 'var(--t-accent)',
            opacity: 0.35,
          }"
          aria-hidden="true"
        />
        <li
          v-for="(item, i) in block?.items ?? []"
          :key="i"
          :style="{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            height: '100%',
          }"
        >
          <span :style="{ flexBasis: '24%', flexShrink: 0 }" aria-hidden="true" />
          <span
            :style="{
              flexShrink: 0,
              width: `${fontSize * 1.6}px`,
              height: `${fontSize * 1.6}px`,
              borderRadius: '9999px',
              background: 'var(--t-accent)',
              color: 'var(--t-bg)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: `${fontSize * 0.8}px`,
              fontWeight: 700,
              position: 'relative',
            }"
          >
            {{ i + 1 }}
          </span>
          <span
            :style="{
              marginTop: `${fontSize * 0.7}px`,
              padding: `0 ${fontSize * 0.35}px`,
              fontSize: `${fontSize * 0.88}px`,
              lineHeight: 1.4,
              color: 'var(--t-text)',
              textAlign: 'center',
              wordBreak: 'keep-all',
            }"
          >
            {{ item.text }}
          </span>
        </li>
      </ol>

      <!-- process — 셰브론 화살표로 이어지는 단계 흐름 (제안서·보고서의 프로세스 도식) -->
      <ol
        v-else-if="bulletVariant === 'process'"
        :style="{ display: 'flex', alignItems: 'stretch', height: '100%', gap: 0 }"
      >
        <li
          v-for="(item, i) in block?.items ?? []"
          :key="i"
          :style="{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: `${fontSize * 0.4}px`,
            padding: `${fontSize * 0.5}px ${fontSize * 0.9}px`,
            marginLeft: i === 0 ? 0 : `-${fontSize * 0.75}px`,
            background: stepColor(i, (block?.items ?? []).length),
            color: 'var(--t-bg)',
            clipPath:
              i === 0
                ? `polygon(0 0, calc(100% - ${fontSize * 0.75}px) 0, 100% 50%, calc(100% - ${fontSize * 0.75}px) 100%, 0 100%)`
                : `polygon(0 0, calc(100% - ${fontSize * 0.75}px) 0, 100% 50%, calc(100% - ${fontSize * 0.75}px) 100%, 0 100%, ${fontSize * 0.75}px 50%)`,
          }"
        >
          <span
            :style="{
              flexShrink: 0,
              fontSize: `${fontSize * 0.72}px`,
              fontWeight: 700,
              opacity: 0.75,
              fontFamily: 'var(--t-font-heading)',
            }"
            aria-hidden="true"
          >
            {{ String(i + 1).padStart(2, '0') }}
          </span>
          <span
            :style="{
              fontSize: `${fontSize * 0.86}px`,
              fontWeight: 600,
              lineHeight: 1.35,
              textAlign: 'center',
              wordBreak: 'keep-all',
            }"
          >
            {{ item.text }}
          </span>
        </li>
      </ol>

      <!-- stack — 계층 구조도. level 0 = 계층 이름, level 1 = 그 계층의 구성요소 -->
      <div
        v-else-if="bulletVariant === 'stack'"
        :style="{
          display: 'flex',
          flexDirection: 'column',
          gap: `${fontSize * 0.4}px`,
          height: '100%',
          justifyContent: 'center',
        }"
      >
        <div
          v-for="(layer, i) in stackLayers"
          :key="i"
          :style="{
            display: 'flex',
            alignItems: 'stretch',
            borderRadius: '6px',
            overflow: 'hidden',
            border: '1px solid color-mix(in oklab, var(--t-muted) 35%, var(--t-bg))',
          }"
        >
          <span
            :style="{
              flexShrink: 0,
              width: '26%',
              display: 'flex',
              alignItems: 'center',
              padding: `${fontSize * 0.5}px ${fontSize * 0.6}px`,
              background: stepColor(i, stackLayers.length),
              color: 'var(--t-bg)',
              fontSize: `${fontSize * 0.88}px`,
              fontWeight: 700,
              lineHeight: 1.3,
              wordBreak: 'keep-all',
            }"
          >
            {{ layer.title }}
          </span>
          <span
            :style="{
              flex: 1,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: `${fontSize * 0.35}px`,
              padding: `${fontSize * 0.45}px ${fontSize * 0.6}px`,
              background: 'color-mix(in oklab, var(--t-accent) 7%, var(--t-bg))',
            }"
          >
            <span
              v-for="(part, j) in layer.parts"
              :key="j"
              :style="{
                padding: `${fontSize * 0.22}px ${fontSize * 0.5}px`,
                borderRadius: '4px',
                background: 'var(--t-bg)',
                border: '1px solid color-mix(in oklab, var(--t-muted) 30%, var(--t-bg))',
                fontSize: `${fontSize * 0.76}px`,
                color: 'var(--t-text)',
                wordBreak: 'keep-all',
              }"
            >
              {{ part }}
            </span>
            <span
              v-if="!layer.parts.length"
              :style="{ fontSize: `${fontSize * 0.76}px`, color: 'var(--t-muted)' }"
            >
              구성요소를 하위 항목으로 추가하세요
            </span>
          </span>
        </div>
      </div>

      <!-- 그리드 — 이니셜 아바타 + 이름/역할 2줄 (team-grid 등 "이름 — 역할" 관례) -->
      <div
        v-else
        :style="{
          display: 'grid',
          gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
          gap: `${fontSize * 0.8}px`,
          height: '100%',
          alignContent: 'center',
        }"
      >
        <div
          v-for="(item, i) in block?.items ?? []"
          :key="i"
          :style="{
            display: 'flex',
            alignItems: 'center',
            gap: `${fontSize * 0.55}px`,
            minWidth: 0,
          }"
        >
          <span
            :style="{
              flexShrink: 0,
              width: `${fontSize * 1.9}px`,
              height: `${fontSize * 1.9}px`,
              borderRadius: '9999px',
              background: 'color-mix(in oklab, var(--t-accent) 16%, var(--t-bg))',
              color: 'var(--t-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: `${fontSize * 0.9}px`,
              fontWeight: 700,
            }"
            aria-hidden="true"
          >
            {{ teamParts(item.text).initial }}
          </span>
          <span :style="{ display: 'flex', flexDirection: 'column', minWidth: 0 }">
            <span
              :style="{
                fontSize: `${fontSize * 0.95}px`,
                fontWeight: 600,
                color: 'var(--t-text)',
                wordBreak: 'keep-all',
              }"
            >
              {{ teamParts(item.text).name }}
            </span>
            <span
              v-if="teamParts(item.text).role"
              :style="{ fontSize: `${fontSize * 0.8}px`, color: 'var(--t-muted)', wordBreak: 'keep-all' }"
            >
              {{ teamParts(item.text).role }}
            </span>
          </span>
        </div>
      </div>
    </template>

    <!-- 이미지 — block.src는 assetId를 해석한 URL (S07 자산 라이브러리에서 주입). 없으면 자리 표시 -->
    <template v-else-if="slotType === 'image'">
      <img
        v-if="block?.src"
        :src="block.src"
        :alt="block.alt ?? ''"
        :style="{
          width: '100%',
          height: '100%',
          objectFit: box.fit ?? 'cover',
          borderRadius: `${box.radius ?? 0}px`,
        }"
      />
      <!--
        사진이 없을 때. 예전에는 회색 상자 + 아이콘 + "이미지" 라벨을 그렸는데, 그게 슬라이드를
        '미완성'으로 보이게 하는 가장 큰 원인이었다(자산 라이브러리에 사진이 0장이라 대부분 여기로 온다).
        템플릿 색으로 만든 면으로 바꿔 '의도한 색면'으로 읽히게 한다.
        안내 아이콘은 편집 중에만 띄운다 — 뷰어·발표·PDF·썸네일에는 나가지 않는다.
      -->
      <div
        v-else
        :style="{
          width: '100%',
          height: '100%',
          borderRadius: `${box.radius ?? 0}px`,
          background:
            'linear-gradient(135deg,' +
            ' color-mix(in oklab, var(--t-primary) 92%, var(--t-bg)) 0%,' +
            ' color-mix(in oklab, var(--t-accent) 72%, var(--t-primary)) 100%)',
          position: 'relative',
          overflow: 'hidden',
        }"
        role="img"
        :aria-label="block?.alt ?? '이미지 자리'"
      >
        <!-- 색면에 결을 준다 — 완전한 단색은 '빈 칸'으로 보인다 -->
        <span
          :style="{
            position: 'absolute',
            right: '-12%',
            top: '-18%',
            width: '62%',
            aspectRatio: '1',
            borderRadius: '9999px',
            background: 'var(--t-bg)',
            opacity: 0.1,
          }"
          aria-hidden="true"
        />
        <span
          :style="{
            position: 'absolute',
            left: '-16%',
            bottom: '-24%',
            width: '54%',
            aspectRatio: '1',
            borderRadius: '9999px',
            background: 'var(--t-bg)',
            opacity: 0.07,
          }"
          aria-hidden="true"
        />
        <span
          v-if="editable"
          :style="{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            color: 'var(--t-bg)',
            opacity: 0.75,
            fontSize: '14px',
          }"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="1.8" />
            <path d="m5 19 5.2-5.2a1.4 1.4 0 0 1 2 0L19 20" />
          </svg>
          이미지 교체
        </span>
      </div>
    </template>

    <!-- 아이콘 -->
    <div
      v-else-if="slotType === 'icon'"
      :style="{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }"
      role="img"
      :aria-label="block?.alt ?? '아이콘'"
    >
      <span
        :style="{
          width: '70%',
          aspectRatio: '1',
          borderRadius: '9999px',
          background: 'color-mix(in oklab, var(--t-accent) 15%, var(--t-bg))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--t-accent)',
          fontSize: `${fontSize * 1.4}px`,
        }"
        aria-hidden="true"
      >✦</span>
    </div>

    <!-- 인용 -->
    <figure
      v-else-if="slotType === 'quote'"
      :style="{ display: 'flex', flexDirection: 'column', gap: `${fontSize * 0.4}px` }"
    >
      <span
        :style="{
          fontFamily: 'var(--t-font-heading)',
          fontSize: `${fontSize * 1.6}px`,
          lineHeight: 1,
          color: 'var(--t-accent)',
          fontWeight: 800,
        }"
        aria-hidden="true"
      >“</span>
      <blockquote
        :style="{
          fontSize: `${fontSize}px`,
          lineHeight: 1.5,
          color: 'var(--t-text)',
          fontWeight: 500,
          wordBreak: 'keep-all',
        }"
      >
        {{ block?.text ?? '' }}
      </blockquote>
      <figcaption
        v-if="block?.cite"
        :style="{ fontSize: `${fontSize * 0.62}px`, color: 'var(--t-muted)' }"
      >
        — {{ block.cite }}
      </figcaption>
    </figure>
  </div>
</template>
