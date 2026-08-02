// 표준 14 레이아웃 샘플 슬라이드 — 렌더 랩·갤러리 프리뷰·위저드 Step3 프리뷰 공용.
// 내용은 제약(templates/README.md) 안의 대표적인 한국 비즈니스 문구.

export const SAMPLE_SLIDES = {
  'title-cover': {
    layout: 'title-cover',
    blocks: [
      { type: 'heading', text: '2027 신제품 출시 전략' },
      { type: 'subheading', text: '전략기획팀 · 2027. 01' },
    ],
  },
  agenda: {
    layout: 'agenda',
    blocks: [
      { type: 'heading', text: '목차' },
      {
        type: 'bullets',
        items: [
          { text: '시장 환경 분석', level: 0 },
          { text: '핵심 전략 방향', level: 0 },
          { text: '실행 로드맵', level: 0 },
          { text: '기대 효과와 지표', level: 0 },
        ],
      },
    ],
  },
  'section-divider': {
    layout: 'section-divider',
    blocks: [
      { type: 'divider-title', text: '1. 시장 환경 분석' },
      { type: 'subheading', text: 'Market Overview' },
    ],
  },
  'bullets-full': {
    layout: 'bullets-full',
    blocks: [
      { type: 'heading', text: '핵심 전략 방향' },
      {
        type: 'bullets',
        items: [
          { text: '프리미엄 라인 중심으로 브랜드 포지셔닝 재정립', level: 0 },
          { text: '온라인 직판 채널 비중 40%까지 확대', level: 0 },
          { text: '출시 첫 분기 마케팅 집중 투자', level: 0 },
          { text: '세부 실행안은 부록 참조', level: 1 },
        ],
      },
    ],
  },
  'bullets-image-right': {
    layout: 'bullets-image-right',
    blocks: [
      { type: 'heading', text: '시장 환경 분석' },
      {
        type: 'bullets',
        items: [
          { text: '국내 시장 규모 연 12% 성장', level: 0 },
          { text: '경쟁사 3사 점유율 합계 61%', level: 0 },
          { text: '온라인 채널 비중 급증', level: 1 },
        ],
      },
      { type: 'image', alt: '시장 성장 그래프', tags: ['growth', 'chart'] },
    ],
  },
  'bullets-image-left': {
    layout: 'bullets-image-left',
    blocks: [
      { type: 'heading', text: '고객 반응 조사' },
      {
        type: 'bullets',
        items: [
          { text: '체험단 만족도 4.6 / 5.0', level: 0 },
          { text: '재구매 의향 78%', level: 0 },
          { text: '개선 요청 1위: 배송 속도', level: 0 },
        ],
      },
      { type: 'image', alt: '고객 조사 현장', tags: ['survey', 'people'] },
    ],
  },
  'two-column-bullets': {
    layout: 'two-column-bullets',
    blocks: [
      { type: 'heading', text: '기회 요인과 위험 요인' },
      {
        type: 'bullets',
        items: [
          { text: '신규 수요층(2030) 유입', level: 0 },
          { text: '규제 완화로 진입장벽 하락', level: 0 },
          { text: '환율 안정화', level: 0 },
        ],
      },
      {
        type: 'bullets',
        items: [
          { text: '원자재 가격 변동성', level: 0 },
          { text: '경쟁사 가격 인하 가능성', level: 0 },
          { text: '물류비 상승 추세', level: 0 },
        ],
      },
    ],
  },
  'image-full-caption': {
    layout: 'image-full-caption',
    blocks: [
      { type: 'image', alt: '신제품 대표 이미지', tags: ['product', 'hero'] },
      { type: 'paragraph', text: '2027년 상반기 출시 예정 신제품 라인업' },
    ],
  },
  quote: {
    layout: 'quote',
    blocks: [
      {
        type: 'quote',
        text: '고객이 원하는 것은 더 많은 기능이 아니라, 더 확실한 경험이다.',
        cite: '고객 인터뷰 중',
      },
    ],
  },
  'big-number': {
    layout: 'big-number',
    blocks: [
      { type: 'heading', text: '첫 분기 목표 매출' },
      { type: 'heading', text: '127억 원' },
      { type: 'paragraph', text: '전년 동기 대비 34% 성장 목표' },
    ],
  },
  timeline: {
    layout: 'timeline',
    blocks: [
      { type: 'heading', text: '실행 로드맵' },
      {
        type: 'bullets',
        items: [
          { text: '1분기 — 제품 최종 검증', level: 0 },
          { text: '2분기 — 파일럿 출시', level: 0 },
          { text: '3분기 — 전국 확대', level: 0 },
          { text: '4분기 — 라인업 확장', level: 0 },
        ],
      },
    ],
  },
  comparison: {
    layout: 'comparison',
    blocks: [
      { type: 'heading', text: '자사 vs 경쟁사' },
      { type: 'subheading', text: '자사' },
      {
        type: 'bullets',
        items: [
          { text: '직판 채널 보유', level: 0 },
          { text: '국내 생산 품질 관리', level: 0 },
        ],
      },
      { type: 'subheading', text: '경쟁사 A' },
      {
        type: 'bullets',
        items: [
          { text: '가격 경쟁력 우위', level: 0 },
          { text: '해외 OEM 의존', level: 0 },
        ],
      },
    ],
  },
  'team-grid': {
    layout: 'team-grid',
    blocks: [
      { type: 'heading', text: '추진 조직' },
      {
        type: 'bullets',
        items: [
          { text: '김OO — 총괄 PM', level: 0 },
          { text: '이OO — 제품 개발', level: 0 },
          { text: '박OO — 마케팅', level: 0 },
          { text: '최OO — 영업', level: 0 },
          { text: '정OO — CS 운영', level: 0 },
          { text: '한OO — 데이터 분석', level: 0 },
        ],
      },
    ],
  },
  'process-flow': {
    layout: 'process-flow',
    blocks: [
      { type: 'heading', text: '서비스 개시 절차' },
      {
        type: 'bullets',
        items: [
          { text: '요건 확정', level: 0 },
          { text: '설계·개발', level: 0 },
          { text: '통합 시험', level: 0 },
          { text: '이행·오픈', level: 0 },
        ],
      },
    ],
  },
  architecture: {
    layout: 'architecture',
    blocks: [
      { type: 'heading', text: '시스템 구성' },
      {
        type: 'bullets',
        items: [
          { text: '표현 계층', level: 0 },
          { text: '스마트웹', level: 1 },
          { text: '모바일 앱', level: 1 },
          { text: '관리자 포털', level: 1 },
          { text: '응용 계층', level: 0 },
          { text: '인증·SSO', level: 1 },
          { text: '상품 관리', level: 1 },
          { text: '거래 처리', level: 1 },
          { text: '데이터 계층', level: 0 },
          { text: '계정계 DB', level: 1 },
          { text: '로그·감사', level: 1 },
        ],
      },
    ],
  },
  closing: {
    layout: 'closing',
    blocks: [
      { type: 'heading', text: '감사합니다' },
      { type: 'subheading', text: '문의: strategy@company.co.kr' },
    ],
  },
};

/** 갤러리·위저드 프리뷰용 대표 슬라이드 3종 */
export const PREVIEW_LAYOUTS = ['title-cover', 'bullets-image-right', 'big-number'];

/** 레이아웃 한글 라벨 — 에디터 피커·슬라이드 추가 모달 공용 (raw id 노출 금지) */
export const LAYOUT_LABELS = {
  'title-cover': '표지',
  agenda: '목차',
  'section-divider': '섹션 간지',
  'bullets-full': '불릿',
  'bullets-image-right': '불릿 + 이미지(우)',
  'bullets-image-left': '불릿 + 이미지(좌)',
  'two-column-bullets': '2단 불릿',
  'image-full-caption': '전면 이미지',
  quote: '인용',
  'big-number': '핵심 수치',
  timeline: '타임라인',
  comparison: '비교',
  'team-grid': '팀 소개',
  'process-flow': '프로세스 흐름',
  architecture: '시스템 구성도',
  closing: '클로징',
};

export function layoutLabel(id) {
  return LAYOUT_LABELS[id] ?? id;
}

export function sampleSlide(layoutId) {
  return SAMPLE_SLIDES[layoutId] ?? SAMPLE_SLIDES['title-cover'];
}

// 슬롯이 없을 때 만들어 쓰는 기본 내용 — 템플릿이 표준 레이아웃에 슬롯을 더 두는 경우
// (예: 제안서 프리미엄의 summary)에도 미리보기가 비지 않게 한다.
const FALLBACK_BY_TYPE = {
  heading: { type: 'heading', text: '핵심 전략 방향' },
  subheading: { type: 'subheading', text: '전략기획팀 · 2027. 01' },
  'divider-title': { type: 'divider-title', text: '1. 시장 환경 분석' },
  paragraph: {
    type: 'paragraph',
    text: '온라인 직판 비중을 40%까지 확대해 첫 분기 매출 127억 원을 달성합니다.',
  },
  bullets: {
    type: 'bullets',
    items: [
      { text: '프리미엄 라인 중심으로 브랜드 재정립', level: 0 },
      { text: '온라인 직판 채널 비중 40%까지 확대', level: 0 },
    ],
  },
  image: { type: 'image', alt: '이미지', tags: ['business'] },
  icon: { type: 'icon', alt: '아이콘' },
  quote: { type: 'quote', text: '고객이 원하는 것은 더 확실한 경험이다.', cite: '고객 인터뷰 중' },
};

/**
 * 템플릿의 슬롯 구성에 맞춘 샘플 슬라이드.
 * 블록은 슬롯 순서대로 매핑되므로(설계서 §5) 슬롯이 다른 템플릿에 고정 픽스처를 쓰면
 * 자리가 밀려 빈 슬라이드로 보인다. 같은 타입의 픽스처 블록을 순서대로 배정하고,
 * 남는 슬롯은 타입별 기본값으로 채운다.
 */
export function sampleSlideFor(template, layoutId) {
  const base = sampleSlide(layoutId);
  const slots = template?.layouts?.[layoutId]?.slots;
  if (!slots) return base;

  const pool = [...(base.blocks ?? [])];
  const blocks = slots.map((slot) => {
    const i = pool.findIndex((b) => b.type === slot.type);
    if (i > -1) return pool.splice(i, 1)[0];
    return FALLBACK_BY_TYPE[slot.type] ?? { type: slot.type, text: '' };
  });
  return { layout: layoutId, blocks };
}
