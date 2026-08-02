// 템플릿 정의 생성기 — 표준 14 레이아웃 기하(base) × 템플릿별 스타일 → template.json
// 사용: node tools/generate-templates.js   (산출물은 templates/<id>/template.json — 커밋 대상)
// 설계서 §6.5 제작 파이프라인의 시드. 기하 수정은 여기서 하고 재생성한다 (templates/README.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- 표준 14 레이아웃 기하 (좌표 0~1, 1280×720 기준) ----
const BASE_LAYOUTS = {
  'title-cover': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'subheading', type: 'subheading' },
    ],
    boxes: {
      heading: { x: 0.08, y: 0.38, w: 0.84, h: 0.18, fontScale: 2.6 },
      subheading: { x: 0.08, y: 0.58, w: 0.84, h: 0.08, fontScale: 1.0 },
    },
    decor: [{ kind: 'bar', x: 0.08, y: 0.34, w: 0.12, h: 0.008, color: 'accent' }],
    constraints: { heading: { maxChars: 30 }, subheading: { maxChars: 40 } },
  },
  agenda: {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets', type: 'bullets' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      bullets: { x: 0.06, y: 0.26, w: 0.88, h: 0.64, fontScale: 1.2 },
    },
    constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
  },
  'section-divider': {
    slots: [
      { name: 'divider-title', type: 'divider-title' },
      { name: 'subheading', type: 'subheading' },
    ],
    boxes: {
      'divider-title': { x: 0.08, y: 0.42, w: 0.84, h: 0.14, fontScale: 2.2 },
      subheading: { x: 0.08, y: 0.58, w: 0.84, h: 0.06, fontScale: 0.9 },
    },
    decor: [{ kind: 'bar', x: 0.08, y: 0.38, w: 0.06, h: 0.008, color: 'accent' }],
    constraints: { 'divider-title': { maxChars: 24 }, subheading: { maxChars: 30 } },
  },
  'bullets-full': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets', type: 'bullets' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      bullets: { x: 0.06, y: 0.24, w: 0.88, h: 0.66, fontScale: 1.0 },
    },
    constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 5, maxCharsPerItem: 48 } },
  },
  'bullets-image-right': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets', type: 'bullets' },
      { name: 'image', type: 'image' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      bullets: { x: 0.06, y: 0.24, w: 0.5, h: 0.66, fontScale: 1.0 },
      image: { x: 0.6, y: 0.24, w: 0.34, h: 0.66, fit: 'cover', radius: 12 },
    },
    constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
  },
  'bullets-image-left': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets', type: 'bullets' },
      { name: 'image', type: 'image' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      image: { x: 0.06, y: 0.24, w: 0.34, h: 0.66, fit: 'cover', radius: 12 },
      bullets: { x: 0.44, y: 0.24, w: 0.5, h: 0.66, fontScale: 1.0 },
    },
    constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 4, maxCharsPerItem: 40 } },
  },
  'two-column-bullets': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets-left', type: 'bullets' },
      { name: 'bullets-right', type: 'bullets' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      'bullets-left': { x: 0.06, y: 0.24, w: 0.42, h: 0.66, fontScale: 1.0 },
      'bullets-right': { x: 0.52, y: 0.24, w: 0.42, h: 0.66, fontScale: 1.0 },
    },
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
      image: { x: 0, y: 0, w: 1, h: 0.82, fit: 'cover', radius: 0 },
      caption: { x: 0.06, y: 0.86, w: 0.88, h: 0.1, fontScale: 1.0 },
    },
    constraints: { caption: { maxChars: 60 } },
  },
  quote: {
    slots: [{ name: 'quote', type: 'quote' }],
    boxes: { quote: { x: 0.1, y: 0.34, w: 0.8, h: 0.28, fontScale: 1.8 } },
    decor: [{ kind: 'bar', x: 0.1, y: 0.3, w: 0.06, h: 0.008, color: 'accent' }],
    constraints: { quote: { maxChars: 80, maxCiteChars: 24 } },
  },
  'big-number': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'number', type: 'heading' },
      { name: 'caption', type: 'paragraph' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.1, w: 0.88, h: 0.1, fontScale: 1.4 },
      number: { x: 0.06, y: 0.3, w: 0.88, h: 0.28, fontScale: 4.2, align: 'center', color: 'accent' },
      caption: { x: 0.06, y: 0.62, w: 0.88, h: 0.16, fontScale: 1.1, align: 'center' },
    },
    constraints: {
      heading: { maxChars: 26 },
      number: { maxChars: 12 },
      caption: { maxChars: 70 },
    },
  },
  timeline: {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets', type: 'bullets' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      bullets: { x: 0.06, y: 0.3, w: 0.88, h: 0.55, fontScale: 1.0, variant: 'timeline' },
    },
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
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      'label-left': { x: 0.06, y: 0.24, w: 0.42, h: 0.07, fontScale: 1.1, color: 'accent' },
      'bullets-left': { x: 0.06, y: 0.34, w: 0.42, h: 0.56, fontScale: 1.0 },
      'label-right': { x: 0.52, y: 0.24, w: 0.42, h: 0.07, fontScale: 1.1, color: 'accent' },
      'bullets-right': { x: 0.52, y: 0.34, w: 0.42, h: 0.56, fontScale: 1.0 },
    },
    constraints: {
      heading: { maxChars: 26 },
      'label-left': { maxChars: 16 },
      'label-right': { maxChars: 16 },
      'bullets-left': { maxItems: 4, maxCharsPerItem: 34 },
      'bullets-right': { maxItems: 4, maxCharsPerItem: 34 },
    },
  },
  'team-grid': {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'bullets', type: 'bullets' },
    ],
    boxes: {
      heading: { x: 0.06, y: 0.07, w: 0.88, h: 0.12, fontScale: 1.6 },
      bullets: { x: 0.06, y: 0.26, w: 0.88, h: 0.64, fontScale: 1.0, variant: 'grid' },
    },
    constraints: { heading: { maxChars: 26 }, bullets: { maxItems: 6, maxCharsPerItem: 30 } },
  },
  closing: {
    slots: [
      { name: 'heading', type: 'heading' },
      { name: 'subheading', type: 'subheading' },
    ],
    boxes: {
      heading: { x: 0.1, y: 0.4, w: 0.8, h: 0.14, fontScale: 2.2, align: 'center' },
      subheading: { x: 0.1, y: 0.56, w: 0.8, h: 0.08, fontScale: 1.0, align: 'center' },
    },
    decor: [{ kind: 'bar', x: 0.44, y: 0.36, w: 0.12, h: 0.008, color: 'accent' }],
    constraints: { heading: { maxChars: 20 }, subheading: { maxChars: 50 } },
  },
};

// ---- 출시 10종 스타일 (카테고리: 보고서|제안서|IR|강의|회사소개|기타) ----
const TEMPLATES = [
  {
    id: 'biz-report-navy',
    name: '비즈니스 보고서 — 네이비',
    category: '보고서',
    colors: { bg: '#FFFFFF', primary: '#1B2A52', accent: '#3E63DD', text: '#1A1A2E', muted: '#6B7280' },
    assetTags: ['business', 'minimal', 'navy', 'photo'],
    promptHints:
      '격식 있는 보고서 톤. 개조식 위주, 수치는 big-number 레이아웃 적극 활용. 표지 부제에 부서명·날짜 포함.',
  },
  {
    id: 'weekly-report-clean',
    name: '주간보고 — 클린',
    category: '보고서',
    colors: { bg: '#FFFFFF', primary: '#0F3460', accent: '#2E86DE', text: '#1C2024', muted: '#60646C' },
    assetTags: ['business', 'office', 'clean', 'photo'],
    promptHints:
      '주간·월간 업무 보고 톤. 간결한 개조식, 진행 상황은 timeline, 성과 수치는 big-number 활용. 마지막에 다음 주 계획 슬라이드.',
  },
  {
    id: 'proposal-minimal',
    name: '제안서 — 미니멀',
    category: '제안서',
    colors: { bg: '#FFFFFF', primary: '#1C2024', accent: '#475569', text: '#1C2024', muted: '#8B8D98' },
    assetTags: ['minimal', 'abstract', 'monochrome', 'photo'],
    promptHints:
      '차분하고 절제된 제안서 톤. 문제 정의 → 해결 방안 → 기대 효과 흐름. comparison으로 대안 비교, 장식 최소화.',
  },
  {
    id: 'proposal-warm',
    name: '제안서 — 웜 오렌지',
    category: '제안서',
    colors: { bg: '#FFFDF9', primary: '#7C2D12', accent: '#EA580C', text: '#292524', muted: '#78716C' },
    assetTags: ['warm', 'people', 'lifestyle', 'photo'],
    promptHints:
      '친근하고 설득력 있는 제안서 톤. 고객 관점의 표현, 사례·후기는 quote 레이아웃 활용.',
  },
  {
    id: 'ir-deep-black',
    name: 'IR — 딥블랙',
    category: 'IR',
    colors: { bg: '#111113', primary: '#EDEDEF', accent: '#8DA4EF', text: '#EDEDEF', muted: '#9BA1A6' },
    assetTags: ['tech', 'dark', 'abstract', 'gradient'],
    promptHints:
      '투자자 대상 IR 톤. 시장 규모·성장률·핵심 지표는 big-number, 경쟁 비교는 comparison, 로드맵은 timeline. 문장은 짧고 자신감 있게.',
  },
  {
    id: 'startup-pitch-bold',
    name: '스타트업 피치 — 볼드',
    category: 'IR',
    colors: { bg: '#FFFFFF', primary: '#3730A3', accent: '#6366F1', text: '#1E1B4B', muted: '#6B7280' },
    assetTags: ['startup', 'tech', 'vivid', 'illustration'],
    promptHints:
      '에너지 있는 피치덱 톤. 한 슬라이드 한 메시지, 훅이 되는 문장. 문제·해결·시장·팀 구조, team-grid 활용.',
  },
  {
    id: 'lecture-clean',
    name: '강의자료 — 클린 그린',
    category: '강의',
    colors: { bg: '#FFFFFF', primary: '#14532D', accent: '#16A34A', text: '#1C2024', muted: '#60646C' },
    assetTags: ['education', 'clean', 'nature', 'illustration'],
    promptHints:
      '학습자 친화적 강의 톤. 개념 정의 → 예시 → 정리 흐름. agenda로 학습 목표 제시, 챕터마다 section-divider.',
  },
  {
    id: 'edu-friendly',
    name: '교육 — 프렌들리',
    category: '강의',
    colors: { bg: '#FFFEF5', primary: '#854D0E', accent: '#F59E0B', text: '#292524', muted: '#78716C' },
    assetTags: ['education', 'friendly', 'colorful', 'illustration'],
    promptHints:
      '쉽고 친근한 교육 톤. 존댓말, 어려운 용어는 풀어서. 퀴즈·질문은 quote 레이아웃으로 환기.',
  },
  {
    id: 'company-intro-modern',
    name: '회사소개 — 모던 블루',
    category: '회사소개',
    colors: { bg: '#FFFFFF', primary: '#0C4A6E', accent: '#0284C7', text: '#0F172A', muted: '#64748B' },
    assetTags: ['corporate', 'building', 'team', 'photo'],
    promptHints:
      '신뢰감 있는 회사소개 톤. 연혁은 timeline, 조직·멤버는 team-grid, 핵심 실적은 big-number. 비전 문구는 quote.',
  },
  {
    id: 'marketing-bold',
    name: '마케팅 보고 — 볼드',
    category: '기타',
    colors: { bg: '#FFFFFF', primary: '#701A75', accent: '#C026D3', text: '#1E1B2E', muted: '#6B7280' },
    assetTags: ['marketing', 'vivid', 'social', 'photo'],
    promptHints:
      '임팩트 있는 마케팅 보고 톤. 성과 지표는 big-number, 채널 비교는 comparison, 캠페인 일정은 timeline.',
  },
];

// 손으로 다듬은 템플릿은 재생성 대상에서 제외한다.
// BASE_LAYOUTS는 "새 템플릿의 출발점"일 뿐이다 — 완성도를 올리는 순간 그 템플릿은 base를
// 벗어나고, 재생성이 그 작업을 통째로 지운다. 한 종씩 다듬어 올라갈 때마다 여기에 추가한다.
const HAND_AUTHORED = new Set(['biz-report-navy']);

for (const t of TEMPLATES) {
  if (HAND_AUTHORED.has(t.id)) {
    console.log(`건너뜀(손으로 다듬음): templates/${t.id}/template.json`);
    continue;
  }
  const def = {
    id: t.id,
    name: t.name,
    category: t.category,
    version: 1,
    tokens: {
      colors: t.colors,
      fonts: { heading: 'Pretendard', body: 'Pretendard' },
    },
    assetTags: t.assetTags,
    promptHints: t.promptHints,
    layouts: BASE_LAYOUTS, // 전 템플릿 14종 구현 — 기하 공통, 개성은 tokens·decor 색이 담당
  };
  const dir = path.join(ROOT, 'templates', t.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'template.json'), JSON.stringify(def, null, 2) + '\n');
  console.log(`생성: templates/${t.id}/template.json (${Object.keys(BASE_LAYOUTS).length} layouts)`);
}
console.log(`완료: ${TEMPLATES.length}종`);
