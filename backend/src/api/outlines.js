import { z } from 'zod';
import { parseBody } from '../lib/validate.js';

// 아웃라인 생성 (설계서 §10.1) — 비회원 허용, IP당 일 3회. 스트리밍(SSE)으로 행 단위 전달.

const outlineRequestSchema = z.object({
  topic: z.string().trim().min(2).max(300),
  slideCount: z.number().int().min(4).max(30).default(12),
  tone: z.enum(['report', 'presentation', 'casual']).default('report'),
  language: z.enum(['ko', 'en']).default('ko'),
  sourceText: z.string().max(50_000).optional(),
});

export async function outlineRoutes(app) {
  app.post('/api/outlines', async (req, reply) => {
    const input = parseBody(outlineRequestSchema, req.body);

    // 비회원은 IP 기준 일 3회, 회원은 유저 기준 분당 10회 (§10.2)
    const authed = Boolean(await app.tryAuth(req));
    if (authed) await app.rateLimiters.generation(req.user.id);
    else await app.rateLimiters.guestOutline(req.ip);

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event) => {
      if (!reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      const { outline } = await app.generateOutline(input, (slide) =>
        send({ type: 'slide', slide })
      );
      send({ type: 'done', outline });
    } catch (err) {
      req.log.error({ err }, '아웃라인 생성 실패');
      send({ type: 'error', message: '아웃라인 생성에 실패했습니다. 다시 시도해 주세요.' });
    } finally {
      reply.raw.end();
    }
    return reply;
  });
}
