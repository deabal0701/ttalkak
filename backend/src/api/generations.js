import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { STAGES } from '../services/generation.js';
import { assertOwner } from '../plugins/auth.js';

const optionsSchema = z.object({
  tone: z.enum(['report', 'presentation', 'casual']).default('report'),
  language: z.enum(['ko', 'en']).default('ko'),
  highQuality: z.boolean().default(false),
});

const outlineInputSchema = z.object({
  slides: z
    .array(z.object({ title: z.string().min(1).max(120), summary: z.string().max(300).default('') }))
    .min(1)
    .max(40),
});

const generateSchema = z.object({
  topic: z.string().trim().min(2).max(300),
  templateId: z.string().min(1),
  outline: outlineInputSchema,
  options: optionsSchema.default({}),
});

export async function generationRoutes(app) {
  const { generationService, generationQueue, progress, prisma } = app;

  app.get('/api/generations/stages', async () => ({ data: { stages: STAGES } }));

  app.post('/api/generations', { preHandler: app.requireAuth }, async (req, reply) => {
    await app.rateLimiters.generation(req.user.id);
    // 무료 저장 한도·past_due 신규 생성 차단 (계획서 §5.2 · 설계서 §11.4)
    await app.planService.assertCanCreateDeck(req.user.id);
    const body = parseBody(generateSchema, req.body);
    const result = await generationService.enqueueDeckGeneration({
      user: req.user,
      queue: generationQueue,
      ...body,
    });
    reply.status(202);
    return { data: result };
  });

  app.get('/api/generations/:id', { preHandler: app.requireAuth }, async (req) => {
    const job = await prisma.generationJob.findUnique({ where: { id: req.params.id } });
    if (!job) throw new AppError(ErrorCodes.JOB_NOT_FOUND, '작업을 찾을 수 없습니다', 404);
    assertOwner(job.userId, req.user);
    return {
      data: {
        id: job.id,
        status: job.status,
        deckId: job.deckId,
        creditsCharged: job.creditsCharged,
        error: job.error,
      },
    };
  });

  // SSE 진행률 (설계서 §10.2) — progress / done / error
  app.get('/api/generations/:id/events', { preHandler: app.requireAuth }, async (req, reply) => {
    const job = await prisma.generationJob.findUnique({ where: { id: req.params.id } });
    if (!job) throw new AppError(ErrorCodes.JOB_NOT_FOUND, '작업을 찾을 수 없습니다', 404);
    assertOwner(job.userId, req.user);

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // Nginx 버퍼링 비활성 (S16 프록시 대비)
    });

    const send = (event) => {
      if (!reply.raw.writableEnded) reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    // 이미 끝난 잡이면 즉시 종료 상태를 보낸다 (재접속·늦은 구독 대비)
    if (job.status === 'succeeded') {
      send({ type: 'done', deckId: job.deckId });
      reply.raw.end();
      return reply;
    }
    if (job.status === 'failed') {
      send({ type: 'error', code: ErrorCodes.GENERATION_FAILED, message: '생성에 실패했습니다' });
      reply.raw.end();
      return reply;
    }

    const unsubscribe = progress.subscribe(job.id, (event) => {
      send(event);
      if (event.type === 'done' || event.type === 'error') {
        unsubscribe();
        reply.raw.end();
      }
    });

    const heartbeat = setInterval(() => {
      if (!reply.raw.writableEnded) reply.raw.write(': ping\n\n');
    }, 15_000);

    req.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
    reply.raw.on('close', () => clearInterval(heartbeat));

    return reply;
  });
}
