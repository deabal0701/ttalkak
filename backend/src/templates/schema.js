import { z } from 'zod';

// 템플릿 정의 스키마 (설계서 §6.2) — 잘못된 정의는 배포 전에 걸러진다.

export const STANDARD_LAYOUT_IDS = [
  'title-cover',
  'section-divider',
  'bullets-full',
  'bullets-image-right',
  'bullets-image-left',
  'two-column-bullets',
  'image-full-caption',
  'quote',
  'big-number',
  'timeline',
  'comparison',
  'team-grid',
  'closing',
  'agenda',
  // 다이어그램 계열 (S18) — 제안서·보고서에서 사진보다 도형이 필요한 자리를 채운다.
  // 데이터는 bullets 그대로 쓰고 box.variant가 그리는 방식을 정한다(렌더러 1벌 원칙 유지).
  'process-flow', // 단계 흐름 (셰브론 화살표)
  'architecture', // 계층 구조도 (level 0 = 계층 이름, level 1 = 그 계층의 구성요소)
];

export const CATEGORIES = ['보고서', '제안서', 'IR', '강의', '회사소개', '기타'];

const BLOCK_TYPES = [
  'heading',
  'subheading',
  'paragraph',
  'bullets',
  'image',
  'icon',
  'quote',
  'divider-title',
];

const ratio = z.number().min(0).max(1);
const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, '색상은 #RRGGBB 형식');

const boxSchema = z.object({
  x: ratio,
  y: ratio,
  w: ratio.refine((v) => v > 0, 'w는 0보다 커야 함'),
  h: ratio.refine((v) => v > 0, 'h는 0보다 커야 함'),
  fontScale: z.number().positive().max(6).optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  radius: z.number().min(0).max(64).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  valign: z.enum(['top', 'middle', 'bottom']).optional(),
  // 템플릿 토큰 참조. `bg`는 배경색으로 글자를 찍는다 —
  // primary decor 위에 텍스트를 얹는 반전 구성(표지·섹션 구분)에 필요하다.
  color: z.enum(['primary', 'accent', 'text', 'muted', 'bg']).optional(),
  // 렌더 힌트 (templates/README.md) — 같은 bullets 데이터를 다른 도형으로 그린다
  variant: z.enum(['timeline', 'grid', 'process', 'stack']).optional(),
});

const slotSchema = z.object({
  name: z.string().min(1),
  type: z.enum(BLOCK_TYPES),
});

// 장식 도형. `bar`·`circle`은 채움, `frame`은 외곽선만 그린다(인용·강조 테두리용).
// opacity로 같은 색을 옅게 깔 수 있어야 단색 슬래브 말고 '면'을 만들 수 있다.
const decorSchema = z.object({
  kind: z.enum(['bar', 'circle', 'frame']),
  x: ratio,
  y: ratio,
  w: ratio,
  h: ratio,
  // `bg`는 어두운 면 위에 밝은 도형을 얹을 때 쓴다 (색면에 결을 주는 용도)
  color: z.enum(['primary', 'accent', 'muted', 'text', 'bg']),
  opacity: z.number().min(0).max(1).optional(), // 미지정 = 1 (불투명)
  radius: z.number().min(0).max(64).optional(), // bar 모서리 굴림
});

const constraintSchema = z.object({
  maxChars: z.number().int().positive().optional(),
  maxItems: z.number().int().positive().optional(),
  maxCharsPerItem: z.number().int().positive().optional(),
  maxCiteChars: z.number().int().positive().optional(),
});

const layoutSchema = z
  .object({
    slots: z.array(slotSchema).min(1),
    boxes: z.record(z.string(), boxSchema),
    decor: z.array(decorSchema).optional(),
    constraints: z.record(z.string(), constraintSchema).optional(),
  })
  .superRefine((layout, ctx) => {
    const slotNames = new Set(layout.slots.map((s) => s.name));
    if (slotNames.size !== layout.slots.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '슬롯 name 중복' });
    }
    for (const name of slotNames) {
      if (!layout.boxes[name]) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `슬롯 "${name}"의 box 누락` });
      }
    }
    for (const key of Object.keys(layout.constraints ?? {})) {
      if (!slotNames.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `constraints "${key}"는 슬롯에 없음` });
      }
    }
  });

export const templateSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'id는 kebab-case'),
    name: z.string().min(1),
    category: z.enum(CATEGORIES),
    version: z.number().int().positive(),
    tokens: z.object({
      colors: z.object({
        bg: hexColor,
        primary: hexColor,
        accent: hexColor,
        text: hexColor,
        muted: hexColor,
      }),
      fonts: z.object({ heading: z.string().min(1), body: z.string().min(1) }),
    }),
    assetTags: z.array(z.string().min(1)).min(1),
    promptHints: z.string().min(1).max(600), // 여기가 커지면 데이터가 로직이 되는 신호 (§8.3)
    // 사람이 읽는 작성 가이드 — 이 템플릿으로 문서를 쓸 때의 요령. 갤러리·위저드가 그대로 보여준다.
    // promptHints(모델용)와 분리한 이유: 대상이 다르면 문장도 다르고, 모델 프롬프트에 사람용
    // 설명이 섞이면 토큰만 늘고 지시가 흐려진다.
    guide: z
      .object({
        summary: z.string().min(1).max(200), // 한 줄 소개
        audience: z.string().min(1).max(120).optional(), // 누구에게 내는 문서인가
        structure: z.array(z.string().min(1)).max(12).optional(), // 권장 목차 흐름
        tips: z.array(z.string().min(1)).max(10).optional(), // 작성 요령
      })
      .optional(),
    layouts: z.record(z.enum(STANDARD_LAYOUT_IDS), layoutSchema),
    enabled: z.boolean().default(true),
  })
  .superRefine((tpl, ctx) => {
    const count = Object.keys(tpl.layouts).length;
    if (count < 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `레이아웃은 최소 10종 구현 (현재 ${count}) — 설계서 §6.4`,
      });
    }
  });
