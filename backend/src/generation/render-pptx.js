import path from 'node:path';
import fs from 'node:fs';
import PptxGenJS from 'pptxgenjs';

// PPTX 렌더러 (설계서 §13.1) — 덱 JSON + template.json → .pptx
// 좌표 규약: 비율(0~1) × 슬라이드 크기(인치). 웹 렌더(1280×720)와 같은 비율을 쓰므로 결과가 일치한다.

const SLIDE_W = 10; // in
const SLIDE_H = 5.63; // in — 16:9
const BASE_FONT_PT = 13.5; // 웹 24px(1280 기준) ≈ 13.5pt(10in 기준). 스케일 비율은 동일하게 유지
const WATERMARK_TEXT = '딸깍 슬라이드로 만들었어요';

/** #RRGGBB → RRGGBB (pptxgenjs는 # 없는 6자리 hex) */
function hex(color) {
  return String(color ?? '#000000').replace('#', '').toUpperCase();
}

function resolveTokenColor(name, colors) {
  return hex(colors[name] ?? colors.text);
}

/** 자산 URL(/library/... 또는 /uploads/...) → 디스크 절대 경로 */
export function resolveAssetPath(src, dataDir) {
  if (!src) return null;
  if (src.startsWith('/library/')) return path.join(dataDir, 'library', src.slice('/library/'.length));
  if (src.startsWith('/uploads/')) return path.join(dataDir, 'uploads', src.slice('/uploads/'.length));
  return null;
}

function textColorFor(slotType, box, colors) {
  if (box.color) return resolveTokenColor(box.color, colors);
  if (slotType === 'heading' || slotType === 'divider-title') return hex(colors.primary);
  if (slotType === 'subheading') return hex(colors.muted);
  return hex(colors.text);
}

function addTextBlock(slide, { block, box, slotType, colors, fonts }) {
  const text = block?.text ?? '';
  if (!text) return;
  const isHeading = slotType === 'heading' || slotType === 'divider-title';
  slide.addText(text, {
    x: box.x * SLIDE_W,
    y: box.y * SLIDE_H,
    w: box.w * SLIDE_W,
    h: box.h * SLIDE_H,
    fontFace: isHeading ? fonts.heading : fonts.body,
    fontSize: BASE_FONT_PT * (box.fontScale ?? 1),
    bold: isHeading,
    color: textColorFor(slotType, box, colors),
    align: box.align ?? 'left',
    valign: box.valign ?? 'top',
    // 텍스트가 상자를 넘치면 축소 — 웹 렌더와 달리 PPT는 잘리지 않고 넘쳐 보이므로
    fit: 'shrink',
    wrap: true,
  });
}

/** #RRGGBB 두 색을 t(0~1)로 섞는다 — 웹 렌더의 color-mix(진행 단계 색)와 같은 역할 */
function mix(from, to, t) {
  const a = hex(from);
  const b = hex(to);
  const ch = (i) => {
    const x = parseInt(a.slice(i, i + 2), 16);
    const y = parseInt(b.slice(i, i + 2), 16);
    return Math.round(x + (y - x) * t)
      .toString(16)
      .padStart(2, '0');
  };
  return (ch(0) + ch(2) + ch(4)).toUpperCase();
}

/**
 * process 변형 — 셰브론 도형으로 단계를 잇는다.
 * 웹은 clip-path, PPT는 진짜 chevron 도형이라 파워포인트에서 그대로 편집된다(§13.1 파리티).
 */
function addProcessBlock(slide, { block, box, colors, fonts }) {
  const items = block?.items ?? [];
  if (items.length === 0) return;
  const x0 = box.x * SLIDE_W;
  const y = box.y * SLIDE_H;
  const w = box.w * SLIDE_W;
  const h = box.h * SLIDE_H;
  const overlap = 0.12; // 셰브론이 서로 물리도록 겹치는 폭(in)
  const step = (w + overlap * (items.length - 1)) / items.length;

  items.forEach((item, i) => {
    slide.addText(`${String(i + 1).padStart(2, '0')}  ${item.text}`, {
      shape: 'chevron',
      x: x0 + i * (step - overlap),
      y,
      w: step,
      h,
      fill: { color: mix(colors.primary, colors.accent, items.length > 1 ? i / (items.length - 1) : 0) },
      line: { type: 'none' },
      fontFace: fonts.body,
      // 셰브론은 좌우 화살촉이 글자 영역을 먹는다 — 같은 글자 수라도 사각형보다 작게 잡아야 안 접힌다
      fontSize: BASE_FONT_PT * (box.fontScale ?? 1) * 0.74,
      bold: true,
      color: hex(colors.bg),
      align: 'center',
      valign: 'middle',
      inset: 0,
      fit: 'shrink',
      wrap: true,
    });
  });
}

/**
 * stack 변형 — 계층 구조도. level 0이 계층 이름(색 블록), 뒤따르는 level 1이 그 계층의 구성요소.
 * 구성요소는 칩을 하나씩 그리는 대신 ' · '로 이어 한 상자에 넣는다 —
 * 파워포인트에서 도형이 수십 개로 흩어지면 편집이 오히려 어려워진다.
 */
function addStackBlock(slide, { block, box, colors, fonts }) {
  const layers = [];
  for (const item of block?.items ?? []) {
    if ((item.level ?? 0) === 0 || layers.length === 0) layers.push({ title: item.text, parts: [] });
    else layers[layers.length - 1].parts.push(item.text);
  }
  if (layers.length === 0) return;

  const x0 = box.x * SLIDE_W;
  const y0 = box.y * SLIDE_H;
  const w = box.w * SLIDE_W;
  const h = box.h * SLIDE_H;
  const gap = 0.06;
  const rowH = (h - gap * (layers.length - 1)) / layers.length;
  const labelW = w * 0.26;
  const size = BASE_FONT_PT * (box.fontScale ?? 1);

  layers.forEach((layer, i) => {
    const y = y0 + i * (rowH + gap);
    const tone = mix(colors.primary, colors.accent, layers.length > 1 ? i / (layers.length - 1) : 0);
    slide.addText(layer.title, {
      shape: 'rect',
      x: x0,
      y,
      w: labelW,
      h: rowH,
      fill: { color: tone },
      line: { type: 'none' },
      fontFace: fonts.heading,
      fontSize: size * 0.88,
      bold: true,
      color: hex(colors.bg),
      align: 'center',
      valign: 'middle',
      fit: 'shrink',
      wrap: true,
    });
    slide.addText(layer.parts.join('   ·   '), {
      shape: 'rect',
      x: x0 + labelW,
      y,
      w: w - labelW,
      h: rowH,
      fill: { color: hex(colors.bg) },
      line: { color: hex(colors.muted), width: 0.75, transparency: 60 },
      fontFace: fonts.body,
      fontSize: size * 0.78,
      color: hex(colors.text),
      align: 'left',
      valign: 'middle',
      inset: 0.12,
      fit: 'shrink',
      wrap: true,
    });
  });
}

function addBulletsBlock(slide, { block, box, colors, fonts }) {
  // 도형으로 그리는 변형은 전용 함수로 넘긴다 — 평범한 불릿으로 떨어지면 도식이 사라진다
  if (box.variant === 'process') return addProcessBlock(slide, { block, box, colors, fonts });
  if (box.variant === 'stack') return addStackBlock(slide, { block, box, colors, fonts });

  const items = block?.items ?? [];
  if (items.length === 0) return;
  slide.addText(
    items.map((item) => ({
      text: item.text,
      options: {
        bullet: { code: (item.level ?? 0) > 0 ? '25CB' : '25A0' }, // ○ / ■
        indentLevel: Math.min(2, Math.max(0, item.level ?? 0)),
        color: (item.level ?? 0) > 0 ? hex(colors.muted) : hex(colors.text),
        fontSize: BASE_FONT_PT * (box.fontScale ?? 1) * ((item.level ?? 0) > 0 ? 0.88 : 1),
        breakLine: true,
      },
    })),
    {
      x: box.x * SLIDE_W,
      y: box.y * SLIDE_H,
      w: box.w * SLIDE_W,
      h: box.h * SLIDE_H,
      fontFace: fonts.body,
      valign: 'top',
      fit: 'shrink',
      wrap: true,
      lineSpacingMultiple: 1.3,
    }
  );
}

function addImageBlock(slide, { block, box, colors, dataDir, logger }) {
  const abs = resolveAssetPath(block?.src, dataDir);
  const frame = {
    x: box.x * SLIDE_W,
    y: box.y * SLIDE_H,
    w: box.w * SLIDE_W,
    h: box.h * SLIDE_H,
  };

  if (abs && fs.existsSync(abs)) {
    slide.addImage({
      path: abs,
      ...frame,
      sizing: { type: box.fit === 'contain' ? 'contain' : 'cover', w: frame.w, h: frame.h },
      altText: block.alt ?? '',
      ...(box.radius ? { rounding: false } : {}), // pptxgenjs rounding은 원형이라 사각 라운드는 미적용
    });
    return;
  }

  // 이미지가 없으면 템플릿 색으로 만든 면을 둔다 — 웹 렌더의 폴백과 같은 인상을 준다.
  // 옅은 회색 자리표시로 두면 내려받은 파일이 '미완성'으로 보인다.
  if (abs) logger?.warn({ src: block.src }, 'PPTX: 자산 파일을 찾을 수 없어 색면으로 대체');
  slide.addShape('rect', { ...frame, fill: { color: hex(colors.primary) } });
  // 결을 주는 원 두 개 (웹 렌더와 같은 구성) — 프레임 밖은 슬라이드가 잘라 준다
  slide.addShape('ellipse', {
    x: frame.x + frame.w * 0.42,
    y: frame.y - frame.h * 0.18,
    w: frame.w * 0.62,
    h: frame.w * 0.62,
    fill: { color: hex(colors.accent), transparency: 55 },
  });
  slide.addShape('ellipse', {
    x: frame.x - frame.w * 0.12,
    y: frame.y + frame.h * 0.55,
    w: frame.w * 0.54,
    h: frame.w * 0.54,
    fill: { color: hex(colors.bg), transparency: 92 },
  });
}

function addQuoteBlock(slide, { block, box, colors, fonts }) {
  const parts = [
    { text: block?.text ?? '', options: { fontSize: BASE_FONT_PT * (box.fontScale ?? 1), bold: true, breakLine: true } },
  ];
  if (block?.cite) {
    parts.push({
      text: `— ${block.cite}`,
      options: { fontSize: BASE_FONT_PT * (box.fontScale ?? 1) * 0.62, color: hex(colors.muted) },
    });
  }
  slide.addText(parts, {
    x: box.x * SLIDE_W,
    y: box.y * SLIDE_H,
    w: box.w * SLIDE_W,
    h: box.h * SLIDE_H,
    fontFace: fonts.body,
    color: hex(colors.text),
    valign: 'top',
    fit: 'shrink',
    wrap: true,
  });
}

/**
 * 덱 → PPTX 버퍼
 * @param {object} input { doc, template, dataDir, watermark, title, logger }
 * @returns {Promise<Buffer>}
 */
export async function renderPptx({ doc, template, dataDir, watermark = false, title, logger }) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'TTALKAK_16x9', width: SLIDE_W, height: SLIDE_H });
  pptx.layout = 'TTALKAK_16x9';
  pptx.title = title ?? '딸깍 슬라이드';
  pptx.company = 'Ttalkak Slide';

  const { colors, fonts } = template.tokens;

  for (const slideDoc of doc.slides ?? []) {
    const layout = template.layouts[slideDoc.layout];
    const slide = pptx.addSlide();
    slide.background = { color: hex(colors.bg) };

    if (!layout) {
      logger?.warn({ layout: slideDoc.layout }, 'PPTX: 알 수 없는 레이아웃 — 건너뜀');
      continue;
    }

    // decor 먼저 (배경 위, 콘텐츠 아래).
    // 웹 렌더(SlideCanvas.decorStyle)와 규칙을 맞춘다 — frame은 외곽선만, opacity는 투명도.
    for (const d of layout.decor ?? []) {
      const color = resolveTokenColor(d.color, colors);
      // pptxgenjs의 transparency는 백분율이고 opacity와 방향이 반대다
      const transparency = Math.round((1 - (d.opacity ?? 1)) * 100);
      const geometry = {
        x: d.x * SLIDE_W,
        y: d.y * SLIDE_H,
        w: d.w * SLIDE_W,
        h: d.h * SLIDE_H,
      };
      if (d.kind === 'frame') {
        slide.addShape('rect', {
          ...geometry,
          fill: { type: 'none' },
          line: { color, width: 1.5, transparency },
        });
      } else {
        slide.addShape(d.kind === 'circle' ? 'ellipse' : 'rect', {
          ...geometry,
          fill: { color, transparency },
        });
      }
    }

    layout.slots.forEach((slot, i) => {
      const block = slideDoc.blocks?.[i];
      const box = layout.boxes[slot.name];
      if (!box) return;
      const ctx = { block, box, slotType: slot.type, colors, fonts, dataDir, logger };
      switch (slot.type) {
        case 'heading':
        case 'subheading':
        case 'paragraph':
        case 'divider-title':
          addTextBlock(slide, ctx);
          break;
        case 'bullets':
          addBulletsBlock(slide, ctx);
          break;
        case 'image':
        case 'icon':
          addImageBlock(slide, ctx);
          break;
        case 'quote':
          addQuoteBlock(slide, ctx);
          break;
        default:
          break;
      }
    });

    if (slideDoc.notes) slide.addNotes(slideDoc.notes);

    // 무료 플랜 워터마크 (§13.1)
    if (watermark) {
      slide.addText(WATERMARK_TEXT, {
        x: SLIDE_W - 3.1,
        y: SLIDE_H - 0.38,
        w: 3,
        h: 0.28,
        fontFace: fonts.body,
        fontSize: 8,
        color: hex(colors.muted),
        align: 'right',
        transparency: 35,
      });
    }
  }

  return pptx.write({ outputType: 'nodebuffer' });
}
