// 템플릿 재설계 생성기 — biz-report-navy v3 문법을 템플릿별 아이덴티티로 변주해
// templates/<id>/template.json을 다시 쓴다 (backend zod 스키마로 즉시 검증).
//
// 진실은 어디까지나 template.json이다(§6.1) — 이 스크립트는 좌표·decor를 손으로 계산하는
// 수고를 덜기 위한 저작 도구다. 개별 파일을 직접 손봤다면 그 변경을 여기에도 반영한 뒤
// 실행해야 한다. 새 템플릿을 추가할 때는 TEMPLATES에 항목을 더한다.
// 실행: node tools/gen-templates.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { templateSchema } = await import(
  pathToFileURL(path.join(REPO, 'backend/src/templates/schema.js'))
);

const ROOT = path.join(REPO, 'templates');

// ---------- 공용 지오메트리 (biz-report-navy v3에서 검증된 값) ----------
const bar = (x, y, w, h, color, opacity, radius) => ({
  kind: 'bar', x, y, w, h, color,
  ...(opacity !== undefined ? { opacity } : {}),
  ...(radius !== undefined ? { radius } : {}),
});
const circle = (x, y, w, h, color, opacity) => ({
  kind: 'circle', x, y, w, h, color,
  ...(opacity !== undefined ? { opacity } : {}),
});
const frame = (x, y, w, h, color, opacity, radius) => ({
  kind: 'frame', x, y, w, h, color,
  ...(opacity !== undefined ? { opacity } : {}),
  ...(radius !== undefined ? { radius } : {}),
});
const box = (x, y, w, h, extra = {}) => ({ x, y, w, h, ...extra });

// 콘텐츠 헤더 3형: tick(악센트 세로선+헤어라인) / underline(굵은 밑줄) / band(상단 색 밴드)
const HEADERS = {
  tick: (S) => ({
    headingBox: box(0.092, 0.075, 0.83, 0.095, { fontScale: 1.5, valign: 'middle' }),
    decor: (w = 0.86) => [
      bar(0.07, 0.088, 0.005, 0.068, 'accent', undefined, S.tickRadius),
      bar(0.07, 0.195, w, 0.0025, S.hairColor ?? 'muted', S.hairOpacity ?? 0.35),
    ],
    bodyY: 0.27,
  }),
  thickTick: () => ({
    headingBox: box(0.095, 0.075, 0.83, 0.1, { fontScale: 1.6, valign: 'middle' }),
    decor: () => [bar(0.07, 0.085, 0.011, 0.075, 'accent')],
    bodyY: 0.27,
  }),
  underline: () => ({
    headingBox: box(0.07, 0.075, 0.86, 0.1, { fontScale: 1.55, valign: 'middle' }),
    decor: () => [bar(0.07, 0.19, 0.13, 0.011, 'accent')],
    bodyY: 0.28,
  }),
  minimal: () => ({
    headingBox: box(0.07, 0.075, 0.86, 0.095, { fontScale: 1.5, valign: 'middle' }),
    decor: (w = 0.86) => [
      bar(0.07, 0.195, w, 0.0022, 'muted', 0.45),
      bar(0.07, 0.1935, 0.07, 0.0045, 'accent'),
    ],
    bodyY: 0.27,
  }),
  band: () => ({
    headingBox: box(0.07, 0.03, 0.86, 0.09, { fontScale: 1.35, valign: 'middle', color: 'bg' }),
    decor: () => [bar(0, 0, 1, 0.15, 'primary'), bar(0, 0.15, 1, 0.006, 'accent')],
    bodyY: 0.24,
  }),
};

// 레이아웃 공장 — 헤더 스타일과 패널 스타일(S)을 받아 14종을 만든다
function buildLayouts(S) {
  const H = S.header();
  const rail = S.rail ? [S.rail] : []; // 전 콘텐츠 슬라이드 공통 장식 (예: 좌측 레일)
  const header = (w) => [...rail, ...H.decor(w)];
  const bodyY = H.bodyY;
  const bodyH = 0.88 - bodyY;

  // 표준 순서(§6.4)대로 정의한다 — Object.keys 순서가 에디터 피커 나열 순서가 된다
  const layouts = {
    'title-cover': S.cover(),

    agenda: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        bullets: box(0.092, bodyY, 0.83, bodyH - 0.02, { fontScale: 1.2, valign: 'middle' }),
      },
      decor: header(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    'section-divider': S.divider(),

    'bullets-full': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        bullets: box(0.092, bodyY, 0.83, bodyH - 0.02, { fontScale: 1.22, valign: 'middle' }),
      },
      decor: header(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 5, maxCharsPerItem: 48 } },
    },

    'bullets-image-right': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' },
      ],
      boxes: {
        heading: { ...H.headingBox, w: 0.47 },
        bullets: box(0.07, bodyY, 0.44, 0.6, { fontScale: 1.05, valign: 'middle' }),
        image: S.imageRight ?? box(0.58, 0, 0.42, 1, { fit: 'cover' }),
      },
      decor: header(0.44),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
    },

    'bullets-image-left': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' },
      ],
      boxes: {
        heading: { ...H.headingBox, x: S.leftHeadingX ?? 0.512, w: 0.42 },
        bullets: box(0.49, bodyY, 0.44, 0.6, { fontScale: 1.05, valign: 'middle' }),
        image: S.imageLeft ?? box(0, 0, 0.42, 1, { fit: 'cover' }),
      },
      decor: [
        ...rail.filter(() => !S.railSkipImageLeft),
        ...H.decor(0.44).map((d) => ({ ...d, x: d.x + 0.42 })),
      ],
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
    },

    'two-column-bullets': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets-left', type: 'bullets' },
        { name: 'bullets-right', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        'bullets-left': box(0.092, bodyY, 0.385, 0.6, { fontScale: 1.05, valign: 'middle' }),
        'bullets-right': box(0.545, bodyY, 0.385, 0.6, { fontScale: 1.05, valign: 'middle' }),
      },
      decor: [...header(), bar(0.499, bodyY + 0.01, 0.0022, 0.56, 'muted', 0.4)],
      constraints: {
        heading: { maxChars: 26 },
        'bullets-left': { maxItems: 4, maxCharsPerItem: 36 },
        'bullets-right': { maxItems: 4, maxCharsPerItem: 36 },
      },
    },

    'image-full-caption': S.imageFull(),

    quote: {
      slots: [{ name: 'quote', type: 'quote' }],
      boxes: {
        quote: box(0.175, 0.31, 0.65, 0.38, { fontScale: 1.55, valign: 'middle' }),
      },
      decor: S.quoteDecor,
      constraints: { quote: { maxChars: 80, maxCiteChars: 24 } },
    },

    'big-number': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'number', type: 'heading' },
        { name: 'caption', type: 'paragraph' },
      ],
      boxes: {
        heading: H.headingBox,
        number: box(0.092, bodyY + 0.05, 0.38, 0.3, {
          fontScale: S.numberScale ?? 3.6,
          color: S.numberColor ?? 'accent',
          valign: 'middle',
        }),
        caption: box(0.545, bodyY + 0.06, 0.38, 0.28, { fontScale: 1.1, valign: 'middle' }),
      },
      decor: [
        ...header(),
        ...(S.numberBadge ?? [circle(0.072, bodyY, 0.115, 0.205, 'accent', 0.16)]),
        bar(0.508, bodyY + 0.075, 0.0022, 0.25, 'muted', 0.45),
      ],
      constraints: {
        heading: { maxChars: 26 },
        number: { maxChars: 12 },
        caption: { maxChars: 60 },
      },
    },

    timeline: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        bullets: box(0.092, bodyY + 0.01, 0.83, 0.6, {
          fontScale: 1.05,
          variant: 'timeline',
          valign: 'middle',
        }),
      },
      decor: header(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 5, maxCharsPerItem: 30 } },
    },

    comparison: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'label-left', type: 'subheading' },
        { name: 'bullets-left', type: 'bullets' },
        { name: 'label-right', type: 'subheading' },
        { name: 'bullets-right', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        'label-left': box(0.107, bodyY + 0.005, 0.35, 0.075, {
          fontScale: 1, color: 'primary', valign: 'middle',
        }),
        'bullets-left': box(0.107, bodyY + 0.105, 0.35, 0.48, { fontScale: 0.95, valign: 'middle' }),
        'label-right': box(0.537, bodyY + 0.005, 0.35, 0.075, {
          fontScale: 1, color: 'primary', valign: 'middle',
        }),
        'bullets-right': box(0.537, bodyY + 0.105, 0.35, 0.48, { fontScale: 0.95, valign: 'middle' }),
      },
      decor: [
        ...header(),
        ...S.panels(bodyY - 0.02),
        bar(0.107, bodyY + 0.088, 0.06, 0.006, 'accent'),
        bar(0.537, bodyY + 0.088, 0.06, 0.006, 'accent'),
      ],
      constraints: {
        heading: { maxChars: 26 },
        'label-left': { maxChars: 16 },
        'label-right': { maxChars: 16 },
        'bullets-left': { maxItems: 4, maxCharsPerItem: 32 },
        'bullets-right': { maxItems: 4, maxCharsPerItem: 32 },
      },
    },

    'team-grid': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        bullets: box(0.092, bodyY + 0.01, 0.83, 0.58, {
          fontScale: 1, variant: 'grid', valign: 'middle',
        }),
      },
      decor: header(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    closing: S.closing(),
  };
  return layouts;
}

// 표지/간지/클로징 텍스트 상자 공용
const coverText = (x, w, headScale = 2.4, headColor, subColor = 'muted') => ({
  heading: box(x, 0.3, w, 0.32, {
    fontScale: headScale, valign: 'bottom',
    ...(headColor ? { color: headColor } : {}),
  }),
  subheading: box(x, 0.655, w, 0.08, { fontScale: 0.95, color: subColor, valign: 'top' }),
});
const COVER_CONSTRAINTS = { heading: { maxChars: 30 }, subheading: { maxChars: 40 } };
const DIVIDER_CONSTRAINTS = { 'divider-title': { maxChars: 24 }, subheading: { maxChars: 40 } };
const CLOSING_CONSTRAINTS = { heading: { maxChars: 20 }, subheading: { maxChars: 40 } };
const dividerSlots = [
  { name: 'divider-title', type: 'divider-title' },
  { name: 'subheading', type: 'subheading' },
];
const coverSlots = [
  { name: 'heading', type: 'heading' },
  { name: 'subheading', type: 'subheading' },
];

// 풀블리드 간지/클로징 (색 슬랩 + 원 + 틱)
const fullBleed = (slots, textKey, opts) => ({
  slots,
  boxes: {
    [textKey]: box(0.07, 0.4, 0.78, textKey === 'heading' ? 0.17 : 0.16, {
      fontScale: opts.scale ?? 2.2, color: opts.textColor ?? 'bg', valign: 'bottom',
    }),
    subheading: box(0.07, textKey === 'heading' ? 0.6 : 0.585, 0.78, 0.08, {
      fontScale: opts.subScale ?? 0.95, color: opts.textColor ?? 'bg', valign: 'top',
    }),
  },
  decor: [
    bar(0, 0, 1, 1, opts.slab),
    ...(opts.extra ?? []),
    bar(0.07, 0.345, 0.09, 0.01, opts.tick ?? 'accent'),
  ],
  constraints: textKey === 'heading' ? CLOSING_CONSTRAINTS : DIVIDER_CONSTRAINTS,
});

// 이미지 풀 캡션 — 하단 색 밴드형
const imageFullBand = (bandColor, tickColor, capColor, bandOpacity) => () => ({
  slots: [
    { name: 'image', type: 'image' },
    { name: 'caption', type: 'paragraph' },
  ],
  boxes: {
    image: box(0, 0, 1, 0.78, { fit: 'cover' }),
    caption: box(0.07, 0.8, 0.86, 0.15, { fontScale: 1, color: capColor, valign: 'middle' }),
  },
  decor: [
    bar(0, 0.78, 1, 0.22, bandColor, bandOpacity),
    bar(0.07, 0.815, 0.05, 0.007, tickColor),
  ],
  constraints: { caption: { maxChars: 60 } },
});

// ---------- 템플릿별 정의 ----------
const TEMPLATES = {
  // ① 회사소개 — 모던 블루: 좌측 슬랩 표지 (네이비의 좌우 반전 + 스카이 톤)
  'company-intro-modern': {
    version: 2,
    style: {
      header: () => HEADERS.tick({}),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.06, 4),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.09, 4),
      ],
      quoteDecor: [
        frame(0.125, 0.245, 0.75, 0.51, 'accent', 0.5),
        bar(0.125, 0.24, 0.11, 0.011, 'accent'),
      ],
      imageFull: imageFullBand('primary', 'accent', 'bg'),
      cover: () => ({
        slots: coverSlots,
        boxes: coverText(0.49, 0.44),
        decor: [
          bar(0, 0, 0.42, 1, 'primary'),
          circle(0.04, 0.09, 0.3, 0.53, 'accent', 0.28),
          circle(0.16, 0.55, 0.26, 0.46, 'bg', 0.1),
          bar(0.49, 0.245, 0.1, 0.01, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () =>
        fullBleed(dividerSlots, 'divider-title', {
          slab: 'primary',
          extra: [circle(0.7, 0.05, 0.36, 0.62, 'accent', 0.16), circle(0, 0.62, 0.26, 0.45, 'bg', 0.08)],
        }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.4, subScale: 1,
          extra: [circle(0.74, 0.42, 0.34, 0.6, 'accent', 0.14)],
        }),
      imageLeft: box(0, 0, 0.42, 1, { fit: 'cover' }),
    },
  },

  // ② 주간보고 — 클린: 상단 문서 밴드
  'weekly-report-clean': {
    version: 2,
    style: {
      header: () => HEADERS.band(),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.61, 'primary', 0.05, 2),
        bar(0.515, y, 0.395, 0.61, 'accent', 0.08, 2),
      ],
      quoteDecor: [
        frame(0.125, 0.245, 0.75, 0.51, 'primary', 0.4),
        bar(0.125, 0.24, 0.11, 0.011, 'accent'),
      ],
      imageRight: box(0.58, 0.156, 0.42, 0.844, { fit: 'cover' }),
      imageLeft: box(0, 0.156, 0.42, 0.844, { fit: 'cover' }),
      imageFull: () => ({
        slots: [
          { name: 'image', type: 'image' },
          { name: 'caption', type: 'paragraph' },
        ],
        boxes: {
          image: box(0, 0.156, 1, 0.63, { fit: 'cover' }),
          caption: box(0.07, 0.82, 0.86, 0.13, { fontScale: 1, valign: 'middle' }),
        },
        decor: [
          bar(0, 0, 1, 0.15, 'primary'),
          bar(0, 0.15, 1, 0.006, 'accent'),
          bar(0.07, 0.8, 0.05, 0.007, 'accent'),
        ],
        constraints: { caption: { maxChars: 60 } },
      }),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.06, 0.86, 0.2, { fontScale: 2.1, color: 'bg', valign: 'middle' }),
          subheading: box(0.07, 0.38, 0.7, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 1, 0.3, 'primary'),
          bar(0, 0.3, 1, 0.008, 'accent'),
          bar(0.07, 0.86, 0.86, 0.0025, 'muted', 0.4),
          bar(0.07, 0.9, 0.06, 0.008, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () => ({
        slots: dividerSlots,
        boxes: {
          'divider-title': box(0.07, 0.42, 0.8, 0.15, { fontScale: 2, valign: 'bottom' }),
          subheading: box(0.07, 0.6, 0.8, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 1, 0.15, 'primary'),
          bar(0, 0.15, 1, 0.006, 'accent'),
          bar(0.07, 0.36, 0.08, 0.01, 'accent'),
        ],
        constraints: DIVIDER_CONSTRAINTS,
      }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.2, subScale: 1,
          extra: [bar(0, 0.74, 1, 0.006, 'accent', 0.5)],
        }),
    },
  },

  // ③ 제안서 — 미니멀: 타이포그래피·헤어라인
  'proposal-minimal': {
    version: 2,
    style: {
      header: () => HEADERS.minimal(),
      panels: (y) => [
        frame(0.085, y, 0.395, 0.63, 'muted', 0.45),
        frame(0.515, y, 0.395, 0.63, 'muted', 0.45),
      ],
      quoteDecor: [
        bar(0.175, 0.24, 0.65, 0.0022, 'muted', 0.5),
        bar(0.175, 0.76, 0.65, 0.0022, 'muted', 0.5),
        bar(0.175, 0.2355, 0.07, 0.0045, 'accent'),
      ],
      numberColor: 'primary',
      numberScale: 3.8,
      numberBadge: [],
      imageFull: () => ({
        slots: [
          { name: 'image', type: 'image' },
          { name: 'caption', type: 'paragraph' },
        ],
        boxes: {
          image: box(0, 0, 1, 0.74, { fit: 'cover' }),
          caption: box(0.07, 0.79, 0.86, 0.12, { fontScale: 1, valign: 'middle' }),
        },
        decor: [bar(0.07, 0.77, 0.86, 0.0022, 'muted', 0.4), bar(0.07, 0.7685, 0.07, 0.0045, 'accent')],
        constraints: { caption: { maxChars: 60 } },
      }),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.36, 0.75, 0.3, { fontScale: 2.7, valign: 'bottom' }),
          subheading: box(0.07, 0.71, 0.6, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0.07, 0.3, 0.04, 0.007, 'accent'),
          bar(0.925, 0.08, 0.0022, 0.5, 'muted', 0.35),
          bar(0.07, 0.88, 0.86, 0.0022, 'muted', 0.4),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () => ({
        slots: dividerSlots,
        boxes: {
          'divider-title': box(0.07, 0.4, 0.8, 0.16, { fontScale: 2.1, valign: 'bottom' }),
          subheading: box(0.07, 0.6, 0.8, 0.06, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0.07, 0.3, 0.86, 0.0022, 'muted', 0.4),
          bar(0.07, 0.72, 0.86, 0.0022, 'muted', 0.4),
          bar(0.07, 0.345, 0.05, 0.007, 'accent'),
        ],
        constraints: DIVIDER_CONSTRAINTS,
      }),
      closing: () =>
        fullBleed(coverSlots, 'heading', { slab: 'primary', scale: 2.3, subScale: 1 }),
    },
  },

  // ④ 제안서 — 웜 오렌지: 하단 슬랩 표지 + 라운드 패널
  'proposal-warm': {
    version: 2,
    style: {
      header: () => HEADERS.tick({ hairOpacity: 0.3 }),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.07, 10),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.12, 10),
      ],
      quoteDecor: [
        frame(0.125, 0.245, 0.75, 0.51, 'accent', 0.55, 12),
        bar(0.125, 0.24, 0.11, 0.011, 'accent', undefined, 6),
      ],
      numberScale: 3.7,
      numberBadge: [circle(0.072, 0.27, 0.115, 0.205, 'accent', 0.14)],
      imageFull: imageFullBand('primary', 'accent', 'bg'),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.28, 0.7, 0.27, { fontScale: 2.4, valign: 'bottom' }),
          subheading: box(0.07, 0.68, 0.6, 0.07, { fontScale: 0.95, color: 'bg', valign: 'top' }),
        },
        decor: [
          bar(0, 0.6, 1, 0.4, 'primary'),
          circle(0.7, 0.42, 0.32, 0.56, 'accent', 0.3),
          circle(0.06, 0.66, 0.2, 0.36, 'bg', 0.08),
          bar(0.07, 0.235, 0.09, 0.01, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () =>
        fullBleed(dividerSlots, 'divider-title', {
          slab: 'primary',
          extra: [circle(0.68, 0.08, 0.34, 0.6, 'accent', 0.2)],
        }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.4, subScale: 1,
          extra: [circle(0.74, 0.44, 0.32, 0.56, 'accent', 0.16)],
        }),
    },
  },

  // ⑤ 교육 — 프렌들리: 라운드·앰버 원
  'edu-friendly': {
    version: 2,
    style: {
      header: () => HEADERS.tick({ tickRadius: 6, hairColor: 'accent', hairOpacity: 0.25 }),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.08, 14),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.14, 14),
      ],
      quoteDecor: [
        frame(0.125, 0.245, 0.75, 0.51, 'accent', 0.6, 14),
        bar(0.125, 0.24, 0.11, 0.011, 'accent', undefined, 6),
      ],
      numberBadge: [circle(0.072, 0.27, 0.115, 0.205, 'accent', 0.2)],
      imageFull: imageFullBand('accent', 'primary', 'text'),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.3, 0.52, 0.3, { fontScale: 2.3, valign: 'bottom' }),
          subheading: box(0.07, 0.66, 0.5, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          circle(0.58, 0.3, 0.52, 0.92, 'accent', 0.9),
          circle(0.78, 0.1, 0.1, 0.18, 'accent', 0.35),
          circle(0.05, 0.76, 0.08, 0.14, 'primary', 0.2),
          bar(0.07, 0.25, 0.08, 0.013, 'accent', undefined, 8),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () =>
        fullBleed(dividerSlots, 'divider-title', {
          slab: 'accent', textColor: 'text', tick: 'primary',
          extra: [circle(0.6, 0.35, 0.44, 0.76, 'bg', 0.18)],
        }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.3, subScale: 1,
          extra: [circle(0.7, 0.4, 0.36, 0.62, 'accent', 0.25)],
        }),
    },
  },

  // ⑥ 강의자료 — 클린 그린: 좌측 레일
  'lecture-clean': {
    version: 2,
    style: {
      header: () => HEADERS.tick({}),
      rail: bar(0, 0, 0.014, 1, 'primary'),
      railSkipImageLeft: true,
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.06, 6),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.1, 6),
      ],
      quoteDecor: [
        bar(0, 0, 0.014, 1, 'primary'),
        frame(0.125, 0.245, 0.75, 0.51, 'accent', 0.5, 6),
        bar(0.125, 0.24, 0.11, 0.011, 'accent'),
      ],
      imageFull: () => ({
        slots: [
          { name: 'image', type: 'image' },
          { name: 'caption', type: 'paragraph' },
        ],
        boxes: {
          image: box(0, 0, 1, 0.78, { fit: 'cover' }),
          caption: box(0.07, 0.8, 0.86, 0.15, { fontScale: 1, color: 'bg', valign: 'middle' }),
        },
        decor: [bar(0, 0.78, 1, 0.22, 'primary'), bar(0.07, 0.815, 0.05, 0.007, 'accent')],
        constraints: { caption: { maxChars: 60 } },
      }),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.11, 0.3, 0.58, 0.3, { fontScale: 2.4, valign: 'bottom' }),
          subheading: box(0.11, 0.66, 0.55, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 0.045, 1, 'primary'),
          bar(0.045, 0, 0.01, 1, 'accent'),
          circle(0.68, 0.12, 0.36, 0.64, 'accent', 0.12),
          bar(0.11, 0.25, 0.08, 0.01, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () =>
        fullBleed(dividerSlots, 'divider-title', {
          slab: 'primary',
          extra: [bar(0, 0, 0.014, 1, 'accent'), circle(0.7, 0.4, 0.34, 0.6, 'accent', 0.18)],
        }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.4, subScale: 1,
          extra: [circle(0.72, 0.42, 0.34, 0.6, 'accent', 0.16)],
        }),
    },
  },

  // ⑦ 마케팅 보고 — 볼드: 풀블리드 플럼 + 대형 원
  'marketing-bold': {
    version: 2,
    style: {
      header: () => HEADERS.underline(),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.08),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.12),
      ],
      quoteDecor: [
        bar(0.125, 0.3, 0.012, 0.4, 'accent'),
        bar(0.125, 0.24, 0.11, 0.011, 'primary'),
      ],
      numberScale: 4.1,
      numberBadge: [circle(0.072, 0.27, 0.13, 0.23, 'accent', 0.18)],
      imageFull: imageFullBand('accent', 'primary', 'bg'),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.32, 0.58, 0.3, { fontScale: 2.7, color: 'bg', valign: 'bottom' }),
          subheading: box(0.07, 0.68, 0.5, 0.07, { fontScale: 0.95, color: 'bg', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 1, 1, 'primary'),
          circle(0.52, 0.1, 0.62, 1, 'accent', 0.32),
          circle(0.8, 0.02, 0.16, 0.28, 'accent', 0.5),
          bar(0.07, 0.26, 0.1, 0.012, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () =>
        fullBleed(dividerSlots, 'divider-title', {
          slab: 'accent', tick: 'primary',
          extra: [circle(0.6, 0.2, 0.5, 0.9, 'primary', 0.35)],
        }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.5, subScale: 1,
          extra: [circle(0.66, 0.34, 0.44, 0.78, 'accent', 0.3)],
        }),
    },
  },

  // ⑧ 스타트업 피치 — 볼드: 풀블리드 인디고 + 반반 간지
  'startup-pitch-bold': {
    version: 2,
    style: {
      header: () => HEADERS.thickTick(),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.05, 8),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.1, 8),
      ],
      quoteDecor: [
        frame(0.125, 0.245, 0.75, 0.51, 'accent', 0.6, 8),
        bar(0.125, 0.24, 0.11, 0.011, 'accent'),
      ],
      numberScale: 4.2,
      numberBadge: [circle(0.072, 0.27, 0.13, 0.23, 'accent', 0.16)],
      imageFull: imageFullBand('primary', 'accent', 'bg'),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.34, 0.65, 0.3, { fontScale: 2.7, color: 'bg', valign: 'bottom' }),
          subheading: box(0.07, 0.7, 0.55, 0.07, { fontScale: 0.95, color: 'bg', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 1, 1, 'primary'),
          circle(0, 0.45, 0.5, 0.9, 'accent', 0.25),
          circle(0.72, 0.05, 0.24, 0.42, 'accent', 0.4),
          bar(0.07, 0.28, 0.1, 0.012, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () => ({
        slots: dividerSlots,
        boxes: {
          'divider-title': box(0.07, 0.42, 0.36, 0.16, { fontScale: 1.9, color: 'bg', valign: 'bottom' }),
          subheading: box(0.56, 0.52, 0.38, 0.08, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 0.5, 1, 'primary'),
          circle(0.26, 0.58, 0.32, 0.52, 'accent', 0.3),
          bar(0.5, 0, 0.006, 1, 'accent'),
          bar(0.07, 0.365, 0.08, 0.01, 'accent'),
        ],
        constraints: DIVIDER_CONSTRAINTS,
      }),
      closing: () =>
        fullBleed(coverSlots, 'heading', {
          slab: 'primary', scale: 2.5, subScale: 1,
          extra: [
            circle(0.66, 0.36, 0.42, 0.74, 'accent', 0.28),
            circle(0.06, 0.08, 0.12, 0.2, 'accent', 0.35),
          ],
        }),
    },
  },

  // ⑨ IR — 딥블랙: 다크 + 글로우
  'ir-deep-black': {
    version: 2,
    style: {
      header: () => HEADERS.tick({ hairOpacity: 0.3 }),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'text', 0.06, 4),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.1, 4),
      ],
      quoteDecor: [
        frame(0.125, 0.245, 0.75, 0.51, 'accent', 0.5),
        bar(0.125, 0.24, 0.11, 0.011, 'accent'),
      ],
      numberScale: 3.8,
      numberBadge: [circle(0.072, 0.27, 0.115, 0.205, 'accent', 0.15)],
      imageFull: () => ({
        slots: [
          { name: 'image', type: 'image' },
          { name: 'caption', type: 'paragraph' },
        ],
        boxes: {
          image: box(0, 0, 1, 0.78, { fit: 'cover' }),
          caption: box(0.07, 0.8, 0.86, 0.15, { fontScale: 1, valign: 'middle' }),
        },
        decor: [bar(0, 0.78, 1, 0.22, 'accent', 0.12), bar(0.07, 0.815, 0.05, 0.007, 'accent')],
        constraints: { caption: { maxChars: 60 } },
      }),
      cover: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.32, 0.6, 0.3, { fontScale: 2.6, valign: 'bottom' }),
          subheading: box(0.07, 0.68, 0.5, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          circle(0.55, 0, 0.55, 1, 'accent', 0.14),
          circle(0.7, 0.55, 0.4, 0.7, 'accent', 0.08),
          bar(0.07, 0.88, 0.86, 0.0022, 'muted', 0.4),
          bar(0.07, 0.27, 0.09, 0.008, 'accent'),
        ],
        constraints: COVER_CONSTRAINTS,
      }),
      divider: () => ({
        slots: dividerSlots,
        boxes: {
          'divider-title': box(0.07, 0.4, 0.8, 0.16, { fontScale: 2.2, valign: 'bottom' }),
          subheading: box(0.07, 0.585, 0.8, 0.08, { fontScale: 0.95, color: 'muted', valign: 'top' }),
        },
        decor: [
          bar(0, 0, 0.012, 1, 'accent'),
          circle(0.6, 0.2, 0.5, 0.8, 'accent', 0.1),
          bar(0.07, 0.345, 0.09, 0.009, 'accent'),
        ],
        constraints: DIVIDER_CONSTRAINTS,
      }),
      closing: () => ({
        slots: coverSlots,
        boxes: {
          heading: box(0.07, 0.4, 0.8, 0.17, { fontScale: 2.4, valign: 'bottom' }),
          subheading: box(0.07, 0.6, 0.8, 0.08, { fontScale: 1, color: 'muted', valign: 'top' }),
        },
        decor: [
          circle(0.55, 0.3, 0.5, 0.8, 'accent', 0.12),
          bar(0.07, 0.345, 0.09, 0.009, 'accent'),
        ],
        constraints: CLOSING_CONSTRAINTS,
      }),
    },
  },
};

// ---------- 생성·검증·기록 ----------
let failed = 0;
for (const [id, def] of Object.entries(TEMPLATES)) {
  const file = path.join(ROOT, id, 'template.json');
  const current = JSON.parse(fs.readFileSync(file, 'utf8'));
  const next = {
    id: current.id,
    name: current.name,
    category: current.category,
    version: def.version,
    tokens: current.tokens,
    assetTags: current.assetTags,
    promptHints: current.promptHints,
    layouts: buildLayouts(def.style),
  };
  if (current.enabled === false) next.enabled = false;

  const parsed = templateSchema.safeParse(next);
  if (!parsed.success) {
    failed += 1;
    console.error(`✗ ${id}`);
    for (const issue of parsed.error.issues) console.error(`   ${issue.path.join('.')}: ${issue.message}`);
    continue;
  }
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  console.log(`✓ ${id} v${def.version} — layouts ${Object.keys(next.layouts).length}`);
}
process.exit(failed ? 1 : 0);
