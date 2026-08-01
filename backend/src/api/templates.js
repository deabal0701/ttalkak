import { CATEGORIES } from '../templates/schema.js';
import { AppError, ErrorCodes } from '../lib/errors.js';

// 템플릿 API (설계서 §10.1) — 정의는 배포 단위로만 바뀌므로 캐시 적극 활용
const CACHE_HEADER = 'public, max-age=300';

export async function templateRoutes(app) {
  app.get('/api/templates', async (req, reply) => {
    const { category } = req.query;
    if (category && !CATEGORIES.includes(category)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '알 수 없는 카테고리입니다', 400);
    }
    reply.header('Cache-Control', CACHE_HEADER);
    return { data: { templates: app.templates.list({ category }), categories: CATEGORIES } };
  });

  // 템플릿 정의는 공개 정보(비밀 없음) — 인쇄 페이지 렌더에서도 그대로 쓴다
  app.get('/api/templates/:id', async (req, reply) => {
    const tpl = app.templates.get(req.params.id);
    reply.header('Cache-Control', CACHE_HEADER);
    return { data: tpl };
  });
}
