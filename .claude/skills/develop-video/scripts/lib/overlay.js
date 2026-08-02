// 화면에 얹는 글자 전부 — 자막(CC), 상단 헤드라인, 강조 뱃지, 로고 워터마크, 엔드카드.
//
// SRT는 유튜브 업로드용 사이드카로만 쓰고 굽기는 ASS로 한다. SRT를 subtitles 필터에 그대로
// 넣으면 libass가 기본 스크립트 해상도(384×288)로 렌더한 뒤 영상 크기로 확대해 글자가 3~4배로
// 튄다. PlayRes를 영상 크기와 맞춘 ASS를 직접 쓰면 FontSize가 곧 픽셀 값이 되고, 스타일을
// 여러 개 둘 수 있어 문구 종류별로 위치·크기를 나눌 수 있다.
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from './util.js';

const DEFAULT_UNITS = 22;

// 한글은 글자폭이 글꼴 크기와 거의 같고 라틴 문자는 그 절반쯤이다. 줄바꿈을 글자 수가 아니라
// 이 '폭 단위'로 계산해야 16:9와 9:16에서 같은 규칙으로 안 넘친다.
const visualWidth = (text) =>
  [...text].reduce((sum, ch) => sum + (ch.codePointAt(0) < 0x1100 ? 0.55 : 1), 0);

export function wrap(text, maxUnits = DEFAULT_UNITS, maxLines = 3) {
  if (visualWidth(text) <= maxUnits) return [text];
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && visualWidth(`${line} ${word}`) > maxUnits) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines); // 넘치면 광고 화면을 가린다
}

const srtStamp = (seconds) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor((ms % 3600000) / 60000))}:${pad(
    Math.floor((ms % 60000) / 1000)
  )},${pad(ms % 1000, 3)}`;
};

const assStamp = (seconds) => {
  const cs = Math.max(0, Math.round(seconds * 100));
  const pad = (n) => String(n).padStart(2, '0');
  return `${Math.floor(cs / 360000)}:${pad(Math.floor((cs % 360000) / 6000))}:${pad(
    Math.floor((cs % 6000) / 100)
  )}.${pad(cs % 100)}`;
};

/** 유튜브 업로드용 사이드카 자막 (CC 트랙) */
export function writeSrt(cues, file, maxUnits = DEFAULT_UNITS) {
  const body = cues
    .filter((c) => c.text?.trim())
    .map(
      (c, i) =>
        `${i + 1}\n${srtStamp(c.start)} --> ${srtStamp(c.end)}\n${wrap(c.text, maxUnits).join('\n')}\n`
    )
    .join('\n');
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

// ASS 색은 &HAABBGGRR — AA는 투명도(00 불투명, FF 완전투명)이고 RGB가 뒤집혀 들어간다.
export function assColour(hex, alpha = 0) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex));
  if (!m) return '&H00FFFFFF';
  const [r, g, b] = [0, 2, 4].map((i) => m[1].slice(i, i + 2));
  return `&H${alpha.toString(16).padStart(2, '0').toUpperCase()}${b}${g}${r}`.toUpperCase();
}

function styleLine(name, s) {
  return (
    `Style: ${name},${s.font},${s.size},${s.primary ?? '&H00FFFFFF'},&H000000FF,` +
    `${s.box ?? '&H8C1A1005'},&H00000000,${s.bold === false ? 0 : -1},0,0,0,100,100,` +
    `${s.spacing ?? 0},0,${s.borderStyle ?? 3},${s.outline ?? 4},${s.shadow ?? 0},${s.alignment ?? 2},` +
    `${s.marginL ?? s.marginH ?? 60},${s.marginR ?? s.marginH ?? 60},${s.marginV ?? 60},1`
  );
}

/**
 * 여러 스타일을 가진 굽기용 ASS를 만든다.
 * @param styles {name: {font,size,alignment,marginH,marginV,primary,box,maxUnits,maxLines}}
 * @param events [{ style, start, end, text }]
 */
export function writeAss(file, { width, height, styles, events }) {
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour,' +
      ' Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline,' +
      ' Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...Object.entries(styles).map(([name, s]) => styleLine(name, s)),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = events
    .filter((e) => e.text?.trim() && e.end > e.start)
    .map((e) => {
      const s = styles[e.style] ?? {};
      const text = wrap(e.text, s.maxUnits ?? DEFAULT_UNITS, s.maxLines ?? 3)
        .join('\\N')
        .replace(/[{}]/g, '');
      return `Dialogue: 0,${assStamp(e.start)},${assStamp(e.end)},${e.style},,0,0,0,,${text}`;
    });
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${[...head, ...lines].join('\n')}\n`, 'utf8');
  return file;
}
