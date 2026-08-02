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
  // 한 슬라이드 한 메시지 — 제목이 화면 상단 1/4을 차지하는 대형 타이포
  jumbo: () => ({
    headingBox: box(0.07, 0.08, 0.86, 0.16, { fontScale: 1.8, valign: 'middle' }),
    decor: () => [bar(0.07, 0.27, 0.12, 0.012, 'accent')],
    bodyY: 0.34,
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

  // 단일 컬럼 본문의 좌표 — 중앙 정렬형(좁은 중앙 컬럼)·에디토리얼형(넓은 좌측 여백)이 여기를 바꾼다.
  // 2단·비교 레이아웃은 좌우 대칭이 구성의 핵심이라 전 템플릿 공통 전폭을 유지한다.
  const BX = S.body?.x ?? 0.092;
  const BW = S.body?.w ?? 0.83;
  // 본문 뒤에 깔리는 카드(라운드 틴트) — 카드형 템플릿만 사용
  const card = (y, h) => (S.bodyCard ? S.bodyCard(BX, y, BW, h) : []);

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
        bullets: box(BX, bodyY, BW, bodyH - 0.02, { fontScale: 1.2, valign: 'middle' }),
      },
      decor: [...header(), ...card(bodyY - 0.04, bodyH + 0.02)],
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
        bullets: box(BX, bodyY, BW, bodyH - 0.02, { fontScale: 1.22, valign: 'middle' }),
      },
      decor: [...header(), ...card(bodyY - 0.04, bodyH + 0.02)],
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 5, maxCharsPerItem: 48 } },
    },

    'bullets-image-right': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' },
      ],
      boxes: {
        // 이미지가 우측 42%를 덮으므로 제목은 좌측 영역 안에 가둔다.
        // (블록은 슬롯 순서대로 그려져 이미지가 나중 — 제목이 겹치면 가려진다)
        heading: S.imageHeading ?? { ...H.headingBox, w: 0.47 },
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
        heading: S.imageHeading
          ? { ...S.imageHeading, x: S.imageHeading.x + 0.49 }
          : { ...H.headingBox, x: S.leftHeadingX ?? 0.512, w: 0.42 },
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
        number: box(BX, bodyY + 0.05, BW * 0.458, 0.3, {
          fontScale: S.numberScale ?? 3.6,
          color: S.numberColor ?? 'accent',
          valign: 'middle',
        }),
        caption: box(BX + BW * 0.546, bodyY + 0.06, BW * 0.458, 0.28, {
          fontScale: 1.1, valign: 'middle',
        }),
      },
      decor: [
        ...header(),
        ...card(bodyY - 0.02, 0.62),
        ...(S.numberBadge ?? [circle(BX - 0.02, bodyY, 0.115, 0.205, 'accent', 0.16)]),
        bar(BX + BW * 0.501, bodyY + 0.075, 0.0022, 0.25, 'muted', 0.45),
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
        bullets: box(BX, bodyY + 0.01, BW, 0.6, {
          fontScale: 1.05,
          variant: 'timeline',
          valign: 'middle',
        }),
      },
      decor: [...header(), ...card(bodyY - 0.03, 0.66)],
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
        bullets: box(BX, bodyY + 0.01, BW, 0.58, {
          fontScale: 1, variant: 'grid', valign: 'middle',
        }),
      },
      decor: header(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    // 다이어그램 2종 — 같은 bullets 데이터를 variant가 다른 도형으로 그린다
    'process-flow': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        bullets: box(BX, bodyY + 0.08, BW, 0.22, {
          fontScale: 1, variant: 'process', valign: 'middle',
        }),
      },
      decor: [...header(), ...card(bodyY + 0.03, 0.32)],
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 5, maxCharsPerItem: 14 } },
    },

    architecture: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: H.headingBox,
        bullets: box(BX, bodyY, BW, bodyH - 0.02, {
          fontScale: 1, variant: 'stack', valign: 'middle',
        }),
      },
      decor: header(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 12, maxCharsPerItem: 16 } },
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

// ---------- 사이드바 골격 (v3 파일럿 — 콘텐츠 슬라이드의 "구성 자체"를 다르게) ----------
// 모든 콘텐츠 슬라이드: 좌측 30% primary 사이드바에 제목이 세로로 들어가고 본문은 우측.
// tick+hairline 계열과 완전히 다른 스켈레톤이라 색을 바꾸지 않아도 다른 템플릿으로 읽힌다.
function buildSidebarLayouts() {
  const SB = 0.3;
  const sidebar = (extra = []) => [
    bar(0, 0, SB, 1, 'primary'),
    circle(0.02, 0.72, 0.2, 0.36, 'bg', 0.08),
    bar(0.055, 0.115, 0.055, 0.008, 'accent'),
    ...extra,
  ];
  const sbHeading = box(0.055, 0.15, 0.195, 0.45, { fontScale: 1.4, color: 'bg', valign: 'top' });
  const X = 0.375; // 본문 시작
  const W = 0.555; // 본문 폭

  return {
    'title-cover': {
      slots: coverSlots,
      boxes: {
        heading: box(X, 0.32, W, 0.3, { fontScale: 2.4, valign: 'bottom' }),
        subheading: box(X, 0.67, 0.5, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
      },
      decor: [
        bar(0, 0, SB, 1, 'primary'),
        circle(0.03, 0.08, 0.24, 0.42, 'accent', 0.3),
        circle(0.05, 0.62, 0.2, 0.35, 'bg', 0.1),
        bar(X, 0.265, 0.09, 0.01, 'accent'),
      ],
      constraints: COVER_CONSTRAINTS,
    },

    agenda: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(X, 0.16, W, 0.68, { fontScale: 1.25, valign: 'middle' }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    'section-divider': {
      slots: dividerSlots,
      boxes: {
        'divider-title': box(X, 0.42, W, 0.16, { fontScale: 2.1, valign: 'bottom' }),
        subheading: box(X, 0.6, 0.5, 0.07, { fontScale: 0.95, color: 'muted', valign: 'top' }),
      },
      decor: [
        bar(0, 0, SB, 1, 'primary'),
        circle(0.04, 0.1, 0.22, 0.38, 'accent', 0.28),
        circle(0.02, 0.72, 0.2, 0.36, 'bg', 0.08),
        bar(X, 0.365, 0.08, 0.009, 'accent'),
      ],
      constraints: DIVIDER_CONSTRAINTS,
    },

    'bullets-full': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(X, 0.16, W, 0.68, { fontScale: 1.2, valign: 'middle' }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 5, maxCharsPerItem: 48 } },
    },

    // 이미지 레이아웃은 상/하 분할 — 사이드바를 유지하면서 이미지가 카드로 뜬다
    'bullets-image-right': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(X, 0.13, W, 0.34, { fontScale: 1.02, valign: 'middle' }),
        image: box(X, 0.51, W, 0.37, { fit: 'cover', radius: 12 }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
    },

    'bullets-image-left': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(X, 0.55, W, 0.33, { fontScale: 1.02, valign: 'middle' }),
        image: box(X, 0.12, W, 0.37, { fit: 'cover', radius: 12 }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
    },

    'two-column-bullets': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets-left', type: 'bullets' },
        { name: 'bullets-right', type: 'bullets' },
      ],
      boxes: {
        heading: sbHeading,
        'bullets-left': box(X, 0.16, 0.26, 0.66, { fontScale: 1, valign: 'middle' }),
        'bullets-right': box(0.675, 0.16, 0.26, 0.66, { fontScale: 1, valign: 'middle' }),
      },
      decor: [...sidebar(), bar(0.653, 0.19, 0.0022, 0.6, 'muted', 0.4)],
      constraints: {
        heading: { maxChars: 26 },
        'bullets-left': { maxItems: 4, maxCharsPerItem: 36 },
        'bullets-right': { maxItems: 4, maxCharsPerItem: 36 },
      },
    },

    'image-full-caption': {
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
    },

    quote: {
      slots: [{ name: 'quote', type: 'quote' }],
      boxes: {
        quote: box(0.42, 0.3, 0.49, 0.4, { fontScale: 1.5, valign: 'middle' }),
      },
      decor: [
        ...sidebar([circle(0.05, 0.3, 0.19, 0.34, 'accent', 0.25)]),
        frame(0.38, 0.24, 0.56, 0.52, 'accent', 0.5, 10),
        bar(0.38, 0.235, 0.1, 0.01, 'accent'),
      ],
      constraints: { quote: { maxChars: 80, maxCiteChars: 24 } },
    },

    'big-number': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'number', type: 'heading' },
        { name: 'caption', type: 'paragraph' },
      ],
      boxes: {
        heading: sbHeading,
        number: box(X, 0.3, W, 0.28, { fontScale: 4, color: 'accent', valign: 'middle' }),
        caption: box(X, 0.62, 0.5, 0.12, { fontScale: 1.05, valign: 'top' }),
      },
      decor: [
        ...sidebar(),
        circle(0.36, 0.24, 0.14, 0.25, 'accent', 0.12),
        bar(X, 0.6, 0.4, 0.0025, 'muted', 0.4),
      ],
      constraints: { heading: { maxChars: 26 }, number: { maxChars: 12 }, caption: { maxChars: 60 } },
    },

    timeline: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(0.36, 0.2, 0.58, 0.6, { fontScale: 1, variant: 'timeline', valign: 'middle' }),
      },
      decor: sidebar(),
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
        heading: sbHeading,
        'label-left': box(0.395, 0.185, 0.225, 0.07, { fontScale: 0.95, color: 'primary', valign: 'middle' }),
        'bullets-left': box(0.395, 0.29, 0.225, 0.48, { fontScale: 0.88, valign: 'middle' }),
        'label-right': box(0.685, 0.185, 0.225, 0.07, { fontScale: 0.95, color: 'primary', valign: 'middle' }),
        'bullets-right': box(0.685, 0.29, 0.225, 0.48, { fontScale: 0.88, valign: 'middle' }),
      },
      decor: [
        ...sidebar(),
        bar(0.375, 0.16, 0.265, 0.66, 'primary', 0.06, 8),
        bar(0.665, 0.16, 0.265, 0.66, 'accent', 0.09, 8),
        bar(0.395, 0.268, 0.05, 0.006, 'accent'),
        bar(0.685, 0.268, 0.05, 0.006, 'accent'),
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
        heading: sbHeading,
        bullets: box(X, 0.18, W, 0.64, { fontScale: 0.95, variant: 'grid', valign: 'middle' }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    'process-flow': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(0.36, 0.38, 0.58, 0.24, { fontScale: 0.95, variant: 'process', valign: 'middle' }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 14 } },
    },

    architecture: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'bullets', type: 'bullets' },
      ],
      boxes: {
        heading: sbHeading,
        bullets: box(X, 0.14, W, 0.72, { fontScale: 0.95, variant: 'stack', valign: 'middle' }),
      },
      decor: sidebar(),
      constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 12, maxCharsPerItem: 16 } },
    },

    closing: fullBleed(coverSlots, 'heading', {
      slab: 'primary', scale: 2.4, subScale: 1,
      extra: [circle(0.74, 0.42, 0.34, 0.6, 'accent', 0.14)],
    }),
  };
}

// ---------- SI 제안서 골격 (국내 공공·금융 제안서 관용 포맷) ----------
// 특징 ① 상단 헤더 밴드 + 챕터 배지 ② **핵심 요약 띠**(이 한 줄이 제안서를 제안서로 만든다)
// ③ 컬러 헤더가 붙은 패널 ④ 하단 푸터 라인. 슬롯에 summary(paragraph)를 넣으면
// 생성 엔진이 레이아웃 슬롯 정의를 그대로 프롬프트에 싣기 때문에(schema.js describeLayouts)
// 엔진 수정 없이 요약문이 채워진다.
function buildProposalLayouts() {
  const BAND = 0.155; // 헤더 밴드 높이
  const SUM = 0.115; // 요약 띠 높이
  const BY = 0.325; // 본문 시작
  const BH = 0.555; // 본문 높이

  const headerDecor = [
    bar(0, 0, 1, BAND, 'primary'),
    bar(0.045, 0, 0.075, BAND, 'accent'), // 챕터 배지
    circle(0.845, 0.012, 0.105, 0.13, 'bg', 0.08), // 밴드 우측 결
    bar(0, BAND, 1, SUM, 'accent', 0.1), // 요약 띠
    bar(0.045, BAND, 0.004, SUM, 'accent'), // 요약 띠 좌측 강조
    bar(0.045, 0.93, 0.91, 0.0022, 'muted', 0.35), // 푸터 라인
  ];
  const headingBox = box(0.15, 0.03, 0.66, 0.095, {
    fontScale: 1.45, color: 'bg', valign: 'middle',
  });
  const summaryBox = box(0.065, BAND + 0.012, 0.87, SUM - 0.024, {
    fontScale: 0.82, valign: 'middle',
  });
  const HEAD_SLOTS = [
    { name: 'heading', type: 'heading' },
    { name: 'summary', type: 'paragraph' },
  ];
  const HEAD_BOXES = { heading: headingBox, summary: summaryBox };
  const HEAD_RULES = { heading: { maxChars: 30 }, summary: { maxChars: 90 } };

  /** 컬러 헤더가 붙은 패널 — 제안서 특유의 '카드 위 라벨' 구성 */
  const panel = (x, w, color) => [
    bar(x, BY, w, 0.062, color),
    frame(x, BY + 0.062, w, BH - 0.062, 'muted', 0.45),
  ];

  return {
    'title-cover': {
      slots: coverSlots,
      boxes: {
        heading: box(0.075, 0.3, 0.55, 0.28, { fontScale: 2.5, color: 'primary', valign: 'bottom' }),
        subheading: box(0.09, 0.63, 0.4, 0.06, { fontScale: 0.9, color: 'bg', valign: 'middle' }),
      },
      decor: [
        bar(0, 0, 1, 1, 'accent', 0.12),
        circle(0.54, 0, 0.62, 1, 'accent', 0.22),
        circle(0.72, 0.45, 0.45, 0.8, 'primary', 0.14),
        bar(0.075, 0.63, 0.24, 0.06, 'primary', undefined, 30), // 날짜 배지
        bar(0.075, 0.245, 0.1, 0.011, 'primary'),
      ],
      constraints: COVER_CONSTRAINTS,
    },

    agenda: {
      slots: HEAD_SLOTS.concat({ name: 'bullets', type: 'bullets' }),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.1, BY, 0.8, BH, { fontScale: 1.15, valign: 'middle' }),
      },
      decor: headerDecor,
      constraints: { ...HEAD_RULES, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    // 챕터 간지 — 상단 흰 면에 챕터 번호 자리, 하단은 연한 색면 (예시 3쪽 구성)
    'section-divider': {
      slots: dividerSlots,
      boxes: {
        'divider-title': box(0.09, 0.62, 0.6, 0.14, { fontScale: 2.2, color: 'primary', valign: 'bottom' }),
        subheading: box(0.09, 0.52, 0.5, 0.06, { fontScale: 0.9, color: 'muted', valign: 'bottom' }),
      },
      decor: [
        bar(0, 0.42, 1, 0.58, 'accent', 0.14),
        circle(0.68, 0.02, 0.34, 0.6, 'accent', 0.2),
        bar(0.09, 0.1, 0.012, 0.24, 'primary'),
        bar(0.09, 0.79, 0.1, 0.011, 'primary'),
      ],
      constraints: DIVIDER_CONSTRAINTS,
    },

    'bullets-full': {
      slots: HEAD_SLOTS.concat({ name: 'bullets', type: 'bullets' }),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.1, BY, 0.8, BH, { fontScale: 1.12, valign: 'middle' }),
      },
      decor: headerDecor,
      constraints: { ...HEAD_RULES, bullets: { maxItems: 5, maxCharsPerItem: 48 } },
    },

    'bullets-image-right': {
      slots: HEAD_SLOTS.concat(
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' }
      ),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.075, BY + 0.02, 0.42, BH - 0.04, { fontScale: 0.98, valign: 'middle' }),
        image: box(0.545, BY, 0.38, BH, { fit: 'cover', radius: 6 }),
      },
      decor: [...headerDecor, ...panel(0.545, 0.38, 'primary').slice(1, 1)],
      constraints: { ...HEAD_RULES, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
    },

    'bullets-image-left': {
      slots: HEAD_SLOTS.concat(
        { name: 'bullets', type: 'bullets' },
        { name: 'image', type: 'image' }
      ),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.505, BY + 0.02, 0.42, BH - 0.04, { fontScale: 0.98, valign: 'middle' }),
        image: box(0.075, BY, 0.38, BH, { fit: 'cover', radius: 6 }),
      },
      decor: headerDecor,
      constraints: { ...HEAD_RULES, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
    },

    // 2단 — 각 단이 컬러 헤더를 가진 패널 (제안서의 기본 문법)
    'two-column-bullets': {
      slots: HEAD_SLOTS.concat(
        { name: 'bullets-left', type: 'bullets' },
        { name: 'bullets-right', type: 'bullets' }
      ),
      boxes: {
        ...HEAD_BOXES,
        'bullets-left': box(0.095, BY + 0.03, 0.36, BH - 0.06, { fontScale: 0.95, valign: 'middle' }),
        'bullets-right': box(0.545, BY + 0.03, 0.36, BH - 0.06, { fontScale: 0.95, valign: 'middle' }),
      },
      // 2단은 라벨 슬롯이 없다 — 빈 색 헤더를 두면 '채우다 만 칸'으로 보이므로 틴트 패널만 쓴다
      decor: [
        ...headerDecor,
        bar(0.075, BY, 0.4, BH, 'primary', 0.05, 6),
        bar(0.525, BY, 0.4, BH, 'accent', 0.08, 6),
        bar(0.075, BY, 0.4, 0.006, 'primary'),
        bar(0.525, BY, 0.4, 0.006, 'accent'),
      ],
      constraints: {
        ...HEAD_RULES,
        'bullets-left': { maxItems: 4, maxCharsPerItem: 36 },
        'bullets-right': { maxItems: 4, maxCharsPerItem: 36 },
      },
    },

    'image-full-caption': {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'image', type: 'image' },
        { name: 'caption', type: 'paragraph' },
      ],
      boxes: {
        heading: headingBox,
        image: box(0.075, 0.21, 0.85, 0.6, { fit: 'cover', radius: 6 }),
        caption: box(0.075, 0.84, 0.85, 0.07, { fontScale: 0.95, valign: 'middle' }),
      },
      decor: [
        bar(0, 0, 1, BAND, 'primary'),
        bar(0.045, 0, 0.075, BAND, 'accent'),
        circle(0.845, 0.012, 0.105, 0.13, 'bg', 0.08),
        bar(0.075, 0.825, 0.05, 0.006, 'accent'),
        bar(0.045, 0.93, 0.91, 0.0022, 'muted', 0.35),
      ],
      constraints: { heading: { maxChars: 30 }, caption: { maxChars: 60 } },
    },

    quote: {
      slots: [
        { name: 'heading', type: 'heading' },
        { name: 'quote', type: 'quote' },
      ],
      boxes: {
        heading: headingBox,
        quote: box(0.17, 0.4, 0.66, 0.3, { fontScale: 1.4, valign: 'middle' }),
      },
      decor: [
        bar(0, 0, 1, BAND, 'primary'),
        bar(0.045, 0, 0.075, BAND, 'accent'),
        circle(0.845, 0.012, 0.105, 0.13, 'bg', 0.08),
        bar(0.12, 0.33, 0.76, 0.44, 'accent', 0.08, 6),
        bar(0.12, 0.33, 0.005, 0.44, 'accent'),
        bar(0.045, 0.93, 0.91, 0.0022, 'muted', 0.35),
      ],
      constraints: { heading: { maxChars: 30 }, quote: { maxChars: 80, maxCiteChars: 24 } },
    },

    'big-number': {
      slots: HEAD_SLOTS.concat(
        { name: 'number', type: 'heading' },
        { name: 'caption', type: 'paragraph' }
      ),
      boxes: {
        ...HEAD_BOXES,
        number: box(0.1, BY + 0.1, 0.36, 0.26, { fontScale: 3.4, color: 'accent', valign: 'middle' }),
        caption: box(0.53, BY + 0.11, 0.37, 0.24, { fontScale: 1.05, valign: 'middle' }),
      },
      decor: [
        ...headerDecor,
        bar(0.075, BY + 0.05, 0.85, 0.4, 'accent', 0.07, 6),
        bar(0.5, BY + 0.12, 0.0022, 0.22, 'muted', 0.45),
      ],
      constraints: { ...HEAD_RULES, number: { maxChars: 12 }, caption: { maxChars: 60 } },
    },

    timeline: {
      slots: HEAD_SLOTS.concat({ name: 'bullets', type: 'bullets' }),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.075, BY + 0.03, 0.85, BH - 0.06, {
          fontScale: 0.95, variant: 'timeline', valign: 'middle',
        }),
      },
      decor: [...headerDecor, bar(0.075, BY, 0.85, 0.5, 'accent', 0.06, 6)],
      constraints: { ...HEAD_RULES, bullets: { maxItems: 5, maxCharsPerItem: 30 } },
    },

    comparison: {
      slots: HEAD_SLOTS.concat(
        { name: 'label-left', type: 'subheading' },
        { name: 'bullets-left', type: 'bullets' },
        { name: 'label-right', type: 'subheading' },
        { name: 'bullets-right', type: 'bullets' }
      ),
      boxes: {
        ...HEAD_BOXES,
        'label-left': box(0.075, BY, 0.4, 0.062, {
          fontScale: 0.95, color: 'bg', align: 'center', valign: 'middle',
        }),
        'bullets-left': box(0.095, BY + 0.085, 0.36, BH - 0.11, { fontScale: 0.92, valign: 'top' }),
        'label-right': box(0.525, BY, 0.4, 0.062, {
          fontScale: 0.95, color: 'bg', align: 'center', valign: 'middle',
        }),
        'bullets-right': box(0.545, BY + 0.085, 0.36, BH - 0.11, { fontScale: 0.92, valign: 'top' }),
      },
      decor: [
        ...headerDecor,
        ...panel(0.075, 0.4, 'primary'),
        ...panel(0.525, 0.4, 'accent'),
      ],
      constraints: {
        ...HEAD_RULES,
        'label-left': { maxChars: 16 },
        'label-right': { maxChars: 16 },
        'bullets-left': { maxItems: 4, maxCharsPerItem: 32 },
        'bullets-right': { maxItems: 4, maxCharsPerItem: 32 },
      },
    },

    'team-grid': {
      slots: HEAD_SLOTS.concat({ name: 'bullets', type: 'bullets' }),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.09, BY + 0.02, 0.82, BH - 0.04, {
          fontScale: 0.92, variant: 'grid', valign: 'middle',
        }),
      },
      decor: [...headerDecor, bar(0.075, BY, 0.85, BH, 'accent', 0.06, 6)],
      constraints: { ...HEAD_RULES, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
    },

    // 제안서에서 가장 많이 쓰이는 두 장 — 추진 절차와 시스템 구성도
    'process-flow': {
      slots: HEAD_SLOTS.concat({ name: 'bullets', type: 'bullets' }),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.075, BY + 0.16, 0.85, 0.22, {
          fontScale: 0.95, variant: 'process', valign: 'middle',
        }),
      },
      decor: [...headerDecor, bar(0.075, BY + 0.08, 0.85, 0.38, 'accent', 0.06, 6)],
      constraints: { ...HEAD_RULES, bullets: { maxItems: 5, maxCharsPerItem: 14 } },
    },

    architecture: {
      slots: HEAD_SLOTS.concat({ name: 'bullets', type: 'bullets' }),
      boxes: {
        ...HEAD_BOXES,
        bullets: box(0.075, BY, 0.85, BH, { fontScale: 0.92, variant: 'stack', valign: 'middle' }),
      },
      decor: headerDecor,
      constraints: { ...HEAD_RULES, bullets: { maxItems: 12, maxCharsPerItem: 16 } },
    },

    closing: {
      slots: coverSlots,
      boxes: {
        heading: box(0.09, 0.42, 0.5, 0.16, { fontScale: 2.4, color: 'primary', valign: 'bottom' }),
        subheading: box(0.09, 0.62, 0.5, 0.07, { fontScale: 1, color: 'muted', valign: 'top' }),
      },
      decor: [
        bar(0, 0, 1, 1, 'accent', 0.12),
        circle(0.56, 0, 0.58, 1, 'accent', 0.2),
        circle(0.74, 0.42, 0.4, 0.72, 'primary', 0.12),
        bar(0.09, 0.365, 0.1, 0.011, 'primary'),
      ],
      constraints: CLOSING_CONSTRAINTS,
    },
  };
}

// ---------- 템플릿별 정의 ----------
const TEMPLATES = {
  // ⑩ 제안서 — 프리미엄: SI 제안서 골격 (헤더 밴드 + 핵심 요약 띠 + 컬러 헤더 패널)
  'proposal-premium': {
    version: 1,
    build: buildProposalLayouts,
  },

  // ① 회사소개 — 모던 블루 v3: 사이드바 골격 파일럿 — 콘텐츠 슬라이드 구성 자체가 다르다
  'company-intro-modern': {
    version: 3,
    build: buildSidebarLayouts,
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

  // ③ 제안서 — 미니멀 v3: **에디토리얼형** — 제목 우측 정렬 + 넓은 좌측 여백(잡지 비대칭)
  'proposal-minimal': {
    version: 3,
    style: {
      body: { x: 0.3, w: 0.62 }, // 좌측을 비워 여백이 지면이 되게 한다
      imageHeading: box(0.06, 0.075, 0.44, 0.095, {
        fontScale: 1.35, align: 'right', valign: 'middle',
      }),
      header: () => ({
        headingBox: box(0.3, 0.075, 0.62, 0.095, {
          fontScale: 1.45, align: 'right', valign: 'middle',
        }),
        // w는 호출부가 주는 본문 폭 — 0.6 미만이면 이미지 레이아웃이라 좌측으로 옮긴다
        decor: (w = 0.62) =>
          w < 0.6
            ? [
                bar(0.06, 0.195, w, 0.0022, 'muted', 0.45),
                bar(0.06, 0.1935, 0.06, 0.0045, 'accent'),
              ]
            : [
                bar(0.3, 0.195, 0.62, 0.0022, 'muted', 0.45),
                bar(0.3, 0.1935, 0.06, 0.0045, 'accent'),
                bar(0.115, 0.075, 0.0022, 0.8, 'muted', 0.3), // 좌측 여백을 가르는 세로 헤어라인
              ],
        bodyY: 0.28,
      }),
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
    version: 3,
    style: {
      // **카드형** — 본문이 라운드 틴트 카드 위에 얹힌다 (학습 자료의 '묶음' 감각)
      body: { x: 0.13, w: 0.75 },
      bodyCard: (bx, y, bw, h) => [
        bar(bx - 0.04, y, bw + 0.08, h, 'accent', 0.1, 18),
        bar(bx - 0.04, y, 0.008, h, 'accent', 0.9, 18),
      ],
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

  // ⑦ 마케팅 보고 — 볼드 v3: **중앙 정렬형** — 제목·본문이 화면 중앙 축에 정렬되는 키노트 구성
  'marketing-bold': {
    version: 3,
    // 중앙 정렬형에서는 수치도 좌우 분할이 아니라 중앙 스택이 맞다
    overrides: () => ({
      'big-number': {
        slots: [
          { name: 'heading', type: 'heading' },
          { name: 'number', type: 'heading' },
          { name: 'caption', type: 'paragraph' },
        ],
        boxes: {
          heading: box(0.15, 0.09, 0.7, 0.11, { fontScale: 1.7, align: 'center', valign: 'middle' }),
          number: box(0.15, 0.36, 0.7, 0.24, {
            fontScale: 3.6, color: 'accent', align: 'center', valign: 'middle',
          }),
          caption: box(0.25, 0.65, 0.5, 0.1, { fontScale: 1.1, align: 'center', valign: 'top' }),
        },
        decor: [
          bar(0.455, 0.225, 0.09, 0.012, 'accent'),
          circle(0.4, 0.31, 0.2, 0.36, 'accent', 0.12),
          bar(0.44, 0.625, 0.12, 0.0025, 'muted', 0.5),
        ],
        constraints: {
          heading: { maxChars: 26 },
          number: { maxChars: 12 },
          caption: { maxChars: 60 },
        },
      },
    }),
    style: {
      body: { x: 0.24, w: 0.52 }, // 좁은 중앙 컬럼 — 여백이 곧 임팩트
      imageHeading: box(0.04, 0.09, 0.48, 0.11, {
        fontScale: 1.5, align: 'center', valign: 'middle',
      }),
      numberScale: 3,
      numberBadge: [],
      header: () => ({
        headingBox: box(0.15, 0.09, 0.7, 0.11, {
          fontScale: 1.7, align: 'center', valign: 'middle',
        }),
        // 이미지 레이아웃(w<0.6)에서는 언더라인도 텍스트 영역 중앙으로 옮긴다
        decor: (w = 0.86) =>
          w < 0.6 ? [bar(0.235, 0.225, 0.09, 0.012, 'accent')] : [bar(0.455, 0.225, 0.09, 0.012, 'accent')],
        bodyY: 0.31,
      }),
      panels: (y) => [
        bar(0.085, y, 0.395, 0.63, 'primary', 0.08),
        bar(0.515, y, 0.395, 0.63, 'accent', 0.12),
      ],
      quoteDecor: [
        bar(0.125, 0.3, 0.012, 0.4, 'accent'),
        bar(0.125, 0.24, 0.11, 0.011, 'primary'),
      ],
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

  // ⑧ 스타트업 피치 — 볼드 v3: **한 슬라이드 한 메시지형** — 점보 제목 + 과감한 여백
  'startup-pitch-bold': {
    version: 3,
    style: {
      body: { x: 0.09, w: 0.7 }, // 우측을 비워 문장이 숨 쉬게 한다
      header: () => HEADERS.jumbo(),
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

  // ⑨ IR — 딥블랙 v3: 다크 글로우 + **핵심 수치·비교는 풀블리드 무대**로 (투자자 대상 임팩트)
  'ir-deep-black': {
    version: 3,
    // 공용 골격 위에 두 레이아웃만 갈아 끼운다 — 나머지는 다크 톤 그대로가 맞다
    overrides: () => ({
      'big-number': {
        slots: [
          { name: 'heading', type: 'heading' },
          { name: 'number', type: 'heading' },
          { name: 'caption', type: 'paragraph' },
        ],
        boxes: {
          heading: box(0.09, 0.16, 0.6, 0.08, { fontScale: 1.1, color: 'muted', valign: 'middle' }),
          number: box(0.09, 0.3, 0.82, 0.3, { fontScale: 5, color: 'accent', valign: 'middle' }),
          caption: box(0.09, 0.66, 0.62, 0.1, { fontScale: 1.15, valign: 'top' }),
        },
        decor: [
          circle(0.52, 0.05, 0.56, 0.95, 'accent', 0.1),
          bar(0.09, 0.63, 0.4, 0.0025, 'muted', 0.4),
          bar(0.09, 0.115, 0.07, 0.008, 'accent'),
        ],
        constraints: {
          heading: { maxChars: 26 },
          number: { maxChars: 12 },
          caption: { maxChars: 60 },
        },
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
          heading: box(0.09, 0.09, 0.82, 0.09, { fontScale: 1.4, valign: 'middle' }),
          'label-left': box(0.09, 0.3, 0.33, 0.075, { fontScale: 1.05, color: 'accent', valign: 'middle' }),
          'bullets-left': box(0.09, 0.4, 0.33, 0.42, { fontScale: 0.95, valign: 'top' }),
          'label-right': box(0.57, 0.3, 0.33, 0.075, { fontScale: 1.05, color: 'muted', valign: 'middle' }),
          'bullets-right': box(0.57, 0.4, 0.33, 0.42, { fontScale: 0.95, valign: 'top' }),
        },
        decor: [
          bar(0.5, 0.26, 0.5, 0.62, 'text', 0.04), // 우측 절반만 옅게 — 자사/경쟁사 무게 차이
          bar(0.09, 0.225, 0.82, 0.0022, 'muted', 0.3),
          bar(0.09, 0.385, 0.05, 0.006, 'accent'),
          bar(0.57, 0.385, 0.05, 0.006, 'muted'),
        ],
        constraints: {
          heading: { maxChars: 26 },
          'label-left': { maxChars: 16 },
          'label-right': { maxChars: 16 },
          'bullets-left': { maxItems: 4, maxCharsPerItem: 32 },
          'bullets-right': { maxItems: 4, maxCharsPerItem: 32 },
        },
      },
    }),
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
    ...(current.guide ? { guide: current.guide } : {}),
    // build가 있으면 전용 골격(사이드바 등), 없으면 공용 골격 + 스타일 변주.
    // overrides는 그 위에 특정 레이아웃만 갈아 끼운다(IR의 풀블리드 수치·비교).
    layouts: {
      ...(def.build ? def.build() : buildLayouts(def.style)),
      ...(def.overrides ? def.overrides() : {}),
    },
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
