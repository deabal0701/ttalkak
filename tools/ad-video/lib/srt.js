// 자막 생성 — 씬 경계와 내레이션 원문을 이미 알고 있으므로 음성 인식(Whisper 등)이 필요 없다.
// 대본 그대로라 오타가 없고, 타이밍은 씬 길이에서 곧바로 나온다.
import fs from 'node:fs';
import { ensureDir } from './util.js';
import path from 'node:path';

const DEFAULT_UNITS = 22;

// 한글은 글자폭이 글꼴 크기와 거의 같고 라틴 문자는 그 절반쯤이다. 줄바꿈을 글자 수가 아니라
// 이 '폭 단위'로 계산해야 16:9와 9:16에서 같은 규칙으로 안 넘친다.
const visualWidth = (text) =>
  [...text].reduce((sum, ch) => sum + (ch.codePointAt(0) < 0x1100 ? 0.55 : 1), 0);

function wrap(text, maxUnits = DEFAULT_UNITS) {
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
  return lines.slice(0, 3); // 3줄을 넘기면 광고 화면을 가린다
}

function stamp(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
  return `${h}:${m}:${s},${String(ms % 1000).padStart(3, '0')}`;
}

/**
 * 유튜브 업로드용 사이드카 자막.
 * @param cues [{ start, end, text }] — 변형(variant)별 재계산된 타임라인
 */
export function writeSrt(cues, file) {
  const body = cues
    .filter((c) => c.text?.trim())
    .map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${wrap(c.text).join('\n')}\n`)
    .join('\n');
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

const assStamp = (seconds) => {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = String(Math.floor((cs % 360000) / 6000)).padStart(2, '0');
  const s = String(Math.floor((cs % 6000) / 100)).padStart(2, '0');
  return `${h}:${m}:${s}.${String(cs % 100).padStart(2, '0')}`;
};

/**
 * 굽기(burn-in)용 자막.
 *
 * SRT를 그대로 subtitles 필터에 넣으면 libass가 기본 스크립트 해상도(384×288)로 렌더한 뒤
 * 영상 크기로 확대하기 때문에 FontSize가 3~4배로 튄다. PlayRes를 영상 크기와 같게 박아두면
 * FontSize가 곧 픽셀 값이 되어 의도한 크기로 나온다.
 */
export function writeAss(cues, file, { width, height, style }) {
  const header = [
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
    `Style: Ad,${style.font},${style.size},&H00FFFFFF,&H000000FF,${style.boxColour},&H00000000,` +
      `${style.bold ? -1 : 0},0,0,0,100,100,0,0,3,${style.pad},0,2,${style.marginH},${style.marginH},${style.marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const events = cues
    .filter((c) => c.text?.trim())
    .map((c) => {
      const text = wrap(c.text, style.maxUnits).join('\\N').replace(/[{}]/g, '');
      return `Dialogue: 0,${assStamp(c.start)},${assStamp(c.end)},Ad,,0,0,0,,${text}`;
    });
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${[...header, ...events].join('\n')}\n`, 'utf8');
  return file;
}
