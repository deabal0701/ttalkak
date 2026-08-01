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

export function loadTemplateRegistry(templatesDir = DEFAULT_DIR) {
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

  return {
    /** 갤러리 목록 (요약) — enabled만, 카테고리 필터 */
    list({ category } = {}) {
      return [...templates.values()]
        .filter((t) => t.enabled && (!category || t.category === category))
        .map((t) => ({
          id: t.id,
          name: t.name,
          category: t.category,
          version: t.version,
          colors: t.tokens.colors,
          layoutIds: Object.keys(t.layouts),
        }));
    },

    /** 전체 정의 — 생성 엔진·프리뷰 렌더용. 없으면 TEMPLATE_NOT_FOUND */
    get(id) {
      const tpl = templates.get(id);
      if (!tpl || !tpl.enabled) {
        throw new AppError(ErrorCodes.TEMPLATE_NOT_FOUND, '템플릿을 찾을 수 없습니다', 404);
      }
      return tpl;
    },

    has(id) {
      return templates.has(id) && templates.get(id).enabled;
    },

    size: templates.size,
  };
}
