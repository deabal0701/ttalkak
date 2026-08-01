import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';

// 운영자 API (설계서 §10.1 `/api/admin/*`). 모든 라우트는 requireAuth → requireAdmin 순서.
// 조회는 읽기 전용, 변경은 크레딧 조정·자산/템플릿 토글 셋뿐이며 전부 감사 로그를 남긴다.

const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function adminRoutes(app) {
  const { adminService, templates } = app;
  // requireAuth가 먼저 돌아야 req.user가 채워진다 — 순서가 뒤집히면 가드가 무력해진다
  const guard = { preHandler: [app.requireAuth, app.requireAdmin] };

  app.get('/api/admin/metrics', guard, async (req) => {
    const { days } = z
      .object({ days: z.coerce.number().int().min(1).max(365).default(30) })
      .parse(req.query);
    return { data: await adminService.metrics({ days }) };
  });

  app.get('/api/admin/users', guard, async (req) => {
    const { limit, offset } = pageSchema.parse(req.query);
    const q = z.string().trim().max(120).default('').parse(req.query.q ?? '');
    return { data: await adminService.listUsers({ q, limit, offset }) };
  });

  /** 크레딧 수동 조정 — 원장 사유 `admin` (§12.9) */
  app.post('/api/admin/users/:id/credits', guard, async (req) => {
    const { delta, note } = parseBody(
      z.object({
        delta: z.number().int().refine((v) => v !== 0, '0은 조정할 수 없습니다'),
        note: z.string().trim().max(200).default(''),
      }),
      req.body
    );
    const result = await adminService.adjustCredits({
      actor: req.user,
      userId: req.params.id,
      delta,
      note,
    });
    if (!result.ok) {
      throw new AppError(ErrorCodes.USER_NOT_FOUND, '사용자를 찾을 수 없습니다', 404);
    }
    return { data: { balance: result.balance } };
  });

  app.get('/api/admin/jobs', guard, async (req) => {
    const { limit, offset } = pageSchema.parse(req.query);
    const status = z
      .enum(['queued', 'running', 'succeeded', 'failed'])
      .optional()
      .parse(req.query.status || undefined);
    return { data: await adminService.listJobs({ status, limit, offset }) };
  });

  app.get('/api/admin/assets', guard, async (req) => {
    const { limit, offset } = pageSchema.parse(req.query);
    const kind = z
      .enum(['image', 'icon', 'illustration'])
      .optional()
      .parse(req.query.kind || undefined);
    return { data: await adminService.listAssets({ kind, limit, offset }) };
  });

  app.post('/api/admin/assets/:id/enabled', guard, async (req) => {
    const { enabled } = parseBody(z.object({ enabled: z.boolean() }), req.body);
    const result = await adminService.setAssetEnabled({ actor: req.user, id: req.params.id, enabled });
    if (!result.ok) throw new AppError(ErrorCodes.NOT_FOUND, '자산을 찾을 수 없습니다', 404);
    return { data: { enabled: result.enabled } };
  });

  /** 템플릿 노출 토글 — 정의 파일은 건드리지 않고 /data의 오버라이드에만 쓴다 */
  app.get('/api/admin/templates', guard, async () => ({ data: { templates: templates.listAll() } }));

  app.post('/api/admin/templates/:id/enabled', guard, async (req) => {
    const { enabled } = parseBody(z.object({ enabled: z.boolean() }), req.body);
    const result = templates.setEnabled(req.params.id, enabled);
    req.log.info({ actorId: req.user.id, templateId: req.params.id, enabled }, '운영자 템플릿 토글');
    return { data: result };
  });
}
