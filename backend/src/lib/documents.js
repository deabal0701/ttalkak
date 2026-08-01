import { AppError, ErrorCodes } from './errors.js';

// 문서 텍스트 추출 (설계서 §14 파일 업로드 · 계획서 §4.2 문서 변환).
// 파서는 전부 순수 JS라 서버에 시스템 의존성이 없다 — PDF: pdfjs-dist, DOCX: mammoth, HTML: cheerio.

export const DOC_MAX_BYTES = 20 * 1024 * 1024; // §14 — Nginx client_max_body_size와 동일
export const RAW_TEXT_MAX = 200_000; // 추출 원문 상한 (요약 입력으로 충분한 분량)
export const MIN_USEFUL_CHARS = 200; // 이보다 짧으면 요약할 내용이 없다고 본다

/** 허용 문서 타입 — 선언 MIME → { ext, kind } */
export const DOC_TYPES = new Map([
  ['application/pdf', { ext: '.pdf', kind: 'pdf' }],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    { ext: '.docx', kind: 'docx' },
  ],
  ['text/plain', { ext: '.txt', kind: 'text' }],
  ['text/markdown', { ext: '.md', kind: 'text' }],
]);

const EXT_KIND = new Map([
  ['.pdf', 'pdf'],
  ['.docx', 'docx'],
  ['.txt', 'text'],
  ['.md', 'text'],
]);

/** 종류별 정식 MIME — 저장 시에는 선언값 대신 이걸 쓴다(선언값은 위장될 수 있다) */
export const CANONICAL_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  text: 'text/plain',
};

/**
 * 코드 포인트 범위 → 정규식 문자 클래스.
 * 정규식 리터럴에 제어문자·비가시 공백을 직접 넣으면 소스가 읽히지 않고 lint에도 걸리므로,
 * 범위를 숫자로 선언하고 여기서 조립한다.
 */
function charClass(ranges) {
  const hex = (n) => '\\u' + n.toString(16).padStart(4, '0');
  const body = ranges.map(([lo, hi]) => (lo === hi ? hex(lo) : hex(lo) + '-' + hex(hi))).join('');
  return new RegExp('[' + body + ']', 'g');
}

// 줄바꿈(0A)·탭(09)·복귀(0D)를 제외한 제어문자
const CONTROL_CHARS = charClass([
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x7f],
]);
// 탭·NBSP·전각 공백 등 눈에 보이지 않는 공백류 → 일반 공백으로 접는다
const ODD_SPACES = charClass([
  [0x09, 0x09],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200b],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
]);

/**
 * 실제 바이트로 종류를 판별한다. **선언 MIME은 신뢰하지 않는다** — 확장자·Content-Type 위장 방어(§14).
 * @returns {'pdf'|'docx'|'text'|null}
 */
export function sniffKind(buffer) {
  if (buffer.length < 4) return null;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  // DOCX는 ZIP 컨테이너 — 로컬 파일 헤더 시그니처로 판별
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    return 'docx';
  }
  return isProbablyText(buffer) ? 'text' : null;
}

/** NUL·과다 제어문자가 없고 UTF-8로 해석되면 텍스트로 본다 */
function isProbablyText(buffer) {
  const head = buffer.subarray(0, 4096);
  if (head.includes(0)) return false;
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(head);
  if (decoded.includes(String.fromCharCode(0xfffd))) return false; // 깨진 UTF-8 = 바이너리
  const control = decoded.match(CONTROL_CHARS)?.length ?? 0;
  return control / Math.max(decoded.length, 1) < 0.05;
}

/**
 * 업로드 파일 검증 — 크기·확장자·선언 MIME·실제 바이트가 모두 맞아야 통과한다.
 * @returns {{kind: string, ext: string}}
 */
export function validateDocument({ buffer, mime, filename }) {
  if (buffer.length > DOC_MAX_BYTES) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, '파일이 20MB를 넘습니다', 413);
  }
  if (buffer.length === 0) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, '빈 파일입니다', 400);
  }

  const name = String(filename ?? '');
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  const byExt = EXT_KIND.get(ext);
  const byMime = DOC_TYPES.get(String(mime ?? '').split(';')[0].trim())?.kind;
  const actual = sniffKind(buffer);

  if (!byExt) {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'PDF·DOCX·TXT 파일만 올릴 수 있습니다', 400);
  }
  // 확장자는 허용 목록이다 — 선언 MIME과 실제 바이트가 모두 그 확장자와 맞아야 통과.
  if (!actual || actual !== byExt || (byMime && byMime !== byExt)) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      '파일 형식이 확장자와 다릅니다. 원본 파일을 다시 올려 주세요',
      400
    );
  }
  return { kind: byExt, ext };
}

/** PDF 텍스트 레이어 추출 — 스캔본(이미지 PDF)은 빈 문자열이 나온다(OCR 미지원) */
async function extractPdf(buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false, // 문서 내 스크립트 평가 차단 (§14)
    disableFontFace: true,
    useSystemFonts: false,
  }).promise;

  try {
    const pages = [];
    let length = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      // hasEOL이 붙은 항목 뒤에 줄바꿈 — 문단 구조를 최소한 보존한다
      const text = content.items
        .map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : ''))
        .join('');
      pages.push(unwrapLines(text));
      length += text.length;
      page.cleanup();
      if (length > RAW_TEXT_MAX) break;
    }
    return { text: pages.join('\n\n'), pageCount: pdf.numPages };
  } finally {
    await pdf.destroy();
  }
}

/**
 * PDF의 하드 줄바꿈을 문단으로 되돌린다.
 * PDF에는 문단 개념이 없어 오른쪽 여백에 닿을 때마다 줄이 끊긴다 — 그대로 두면
 * 한 문장이 여러 조각으로 요약 모델에 들어간다. 그 페이지에서 가장 긴 줄에 가까운
 * 줄만 "여백에 닿아 끊긴 줄"로 보고 다음 줄과 잇는다(제목·목록처럼 짧은 줄은 보존).
 */
export function unwrapLines(text) {
  const lines = String(text).split('\n').map((line) => line.trim());
  const longest = lines.reduce((max, line) => Math.max(max, line.length), 0);
  if (longest < 30) return lines.join('\n');

  const threshold = longest * 0.8;
  const out = [];
  for (const line of lines) {
    const previous = out[out.length - 1];
    const continues =
      previous &&
      previous.length >= threshold &&
      line &&
      !/^[-•*\d]/.test(line) && // 목록 항목은 새 줄로 둔다
      !/[.!?:;)\]]$/.test(previous);
    if (continues) out[out.length - 1] = `${previous} ${line}`;
    else out.push(line);
  }
  return out.join('\n');
}

async function extractDocx(buffer) {
  const mammoth = (await import('mammoth')).default;
  const { value } = await mammoth.extractRawText({ buffer });
  return { text: value, pageCount: null };
}

/**
 * 파일 버퍼 → 평문. 종류별 파서를 고르고 정규화까지 마친 텍스트를 돌려준다.
 * @param {{buffer: Buffer, kind: string}} input
 */
export async function extractText({ buffer, kind }) {
  let result;
  try {
    if (kind === 'pdf') result = await extractPdf(buffer);
    else if (kind === 'docx') result = await extractDocx(buffer);
    else result = { text: stripBom(buffer.toString('utf8')), pageCount: null };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      '문서를 읽을 수 없습니다. 파일이 손상되었거나 암호가 걸려 있을 수 있어요',
      400
    );
  }

  const text = normalizeText(result.text);
  if (text.length < MIN_USEFUL_CHARS) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      kind === 'pdf'
        ? '문서에서 텍스트를 찾지 못했습니다. 스캔한 PDF는 아직 지원하지 않아요'
        : '문서에 참고할 만한 텍스트가 없습니다',
      400
    );
  }
  return { text, pageCount: result.pageCount };
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 공백·제어문자 정규화 + 상한 절삭 */
export function normalizeText(raw) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS, '')
    .replace(ODD_SPACES, ' ')
    .replace(/ {2,}/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, RAW_TEXT_MAX);
}

/**
 * HTML → 본문 텍스트. 내비게이션·스크립트를 걷어내고 본문 후보를 우선한다.
 * @returns {{title: string, text: string}}
 */
export async function extractFromHtml(html) {
  const { load } = await import('cheerio');
  const $ = load(html);
  const title = ($('meta[property="og:title"]').attr('content') || $('title').text() || '').trim();

  $('script, style, noscript, iframe, svg, nav, header, footer, aside, form, template').remove();
  const candidate = ['article', 'main', '[role="main"]', '#content', '.content']
    .map((selector) => $(selector).first())
    .find((node) => node.length > 0 && node.text().trim().length > 400);

  const root = candidate ?? $('body');
  // 블록 요소 뒤에 줄바꿈을 넣어야 문단이 한 줄로 붙어버리지 않는다
  root.find('p, div, li, h1, h2, h3, h4, h5, h6, br, tr').each((_, el) => {
    $(el).append('\n');
  });

  return { title, text: normalizeText(root.text()) };
}

/**
 * 프롬프트 주입 격리 (§14) — 자료를 `<자료>` 태그로 감싸기 전에 태그 흉내를 무력화한다.
 * 모델이 이 블록을 "내용"으로만 읽도록 시스템 지침에서 못박는 것과 한 쌍이다.
 */
export function isolateSource(text) {
  return normalizeText(text)
    .replace(/<\/?\s*자료\s*>/g, '[자료]')
    .replace(/<\/?\s*(system|assistant|human|user)\b[^>]*>/gi, '');
}
