import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateSchema } from './schema.js';
import { AppError, ErrorCodes } from '../lib/errors.js';

// 템플릿 레지스트리 — 앱 기동 시 templates/ 전체를 로드·검증한다 (설계서 §9.2).
// 잘못된 정의는 기동 실패로 이어져 배포 전에 걸러진다.

const DEFAULT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../templates'
);

/**
 * 운영자가 끈 템플릿 목록은 `<DATA_DIR>/template-overrides.json`에 남긴다.
 * 템플릿 정의는 저장소 파일이 진실이므로(§6.1) template.json을 되쓰지 않는다 —
 * 되쓰면 배포마다 초기화되고 저장소 상태와 어긋난다. 운영 상태는 /data에만 둔다.
 */
function loadOverrides(dataDir) {
  if (!dataDir) return {};
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, 'template-overrides.json'), 'utf8'));
  } catch {
    return {}; // 파일이 없거나 깨졌으면 정의 파일 값을 그대로 쓴다
  }
}

function saveOverrides(dataDir, overrides) {
  const file = path.join(dataDir, 'template-overrides.json');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(overrides, null, 2));
}

export function loadTemplateRegistry(templatesDir = DEFAULT_DIR, { dataDir = '' } = {}) {
  const templates = new Map();
  const errors = [];

  const entries = fs
    .readdirSync(templatesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory());

  for (const entry of entries) {
    const file = path.join(templatesDir, entry.name, 'template.json');
    if (!fs.existsSync(file)) continue;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      errors.push(`${entry.name}: JSON 파싱 실패 — ${err.message}`);
      continue;
    }
    const parsed = templateSchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      errors.push(`${entry.name}: ${detail}`);
      continue;
    }
    if (parsed.data.id !== entry.name) {
      errors.push(`${entry.name}: 디렉토리명과 id(${parsed.data.id}) 불일치`);
      continue;
    }
    templates.set(parsed.data.id, parsed.data);
  }

  if (errors.length > 0) {
    throw new Error(`템플릿 정의 검증 실패:\n  - ${errors.join('\n  - ')}`);
  }
  if (templates.size === 0) {
    throw new Error(`템플릿이 없습니다: ${templatesDir}`);
  }

  const overrides = loadOverrides(dataDir);
  /** 정의 파일의 enabled에 운영자 토글을 덮어쓴 실효값 */
  const isEnabled = (tpl) => overrides[tpl.id] ?? tpl.enabled;

  return {
    /** 갤러리 목록 (요약) — enabled만, 카테고리 필터 */
    list({ category } = {}) {
      return [...templates.values()]
        .filter((t) => isEnabled(t) && (!category || t.category === category))
        .map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          version: t.version,
          colors: t.tokens.colors,
          layoutIds: Object.keys(t.layouts),
          guide: t.guide ?? null, // 갤러리 카드에서 바로 "어떻게 쓰는 템플릿인지" 보여준다
        }));
    },

    /** 운영자용 — 꺼진 템플릿까지 전부 (§12.9) */
    listAll() {
      return [...templates.values()].map((t) => ({
        id: t.id,
        name: t.name,
        category: t.category,
        version: t.version,
        enabled: isEnabled(t),
        overridden: t.id in overrides,
        layoutCount: Object.keys(t.layouts).length,
      }));
    },

    /** 전체 정의 — 생성 엔진·프리뷰 렌더용. 없으면 TEMPLATE_NOT_FOUND */
    get(id) {
      const tpl = templates.get(id);
      if (!tpl || !isEnabled(tpl)) {
        throw new AppError(ErrorCodes.TEMPLATE_NOT_FOUND, '템플릿을 찾을 수 없습니다', 404);
      }
      return tpl;
    },

    has(id) {
      const tpl = templates.get(id);
      return Boolean(tpl && isEnabled(tpl));
    },

    /** 운영자 토글 — /data에 즉시 영속화한다(재기동 후에도 유지) */
    setEnabled(id, enabled) {
      const tpl = templates.get(id);
      if (!tpl) {
        throw new AppError(ErrorCodes.TEMPLATE_NOT_FOUND, '템플릿을 찾을 수 없습니다', 404);
      }
      if (enabled === tpl.enabled) delete overrides[id]; // 정의 파일과 같아지면 오버라이드를 지운다
      else overrides[id] = enabled;
      if (dataDir) saveOverrides(dataDir, overrides);
      return { id, enabled: isEnabled(tpl) };
    },

    size: templates.size,
  };
}
