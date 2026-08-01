import { AppError, ErrorCodes } from '../lib/errors.js';

// 덱 생성 오케스트레이션 (설계서 §8.1) — 크레딧 선차감 → 잡 등록 → 워커 실행 → 진행률 → 저장.
// 실패 시 크레딧 자동 환불 (§8.4).

export const DECK_CREDIT_COST = 40;
export const HIGH_QUALITY_MULTIPLIER = 1.5;

export const STAGES = ['아웃라인 확인', '본문 작성', '이미지 배치', '마무리'];

export function creditCostFor({ highQuality }) {
  return highQuality ? Math.round(DECK_CREDIT_COST * HIGH_QUALITY_MULTIPLIER) : DECK_CREDIT_COST;
}

export function createGenerationService({
  prisma,
  credits,
  templates,
  composeDeck,
  progress,
  logger,
  matchAssets,
}) {
  /** 워커 본체 — 큐 핸들러로 등록된다 */
  async function runJob({ id: jobId }) {
    const job = await prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!job) {
      logger.error({ jobId }, '잡을 찾을 수 없습니다');
      return;
    }
    const { outline, templateId, topic, tone, language, highQuality } = job.input;

    const emit = (stage, current, total, message) =>
      progress.publish(jobId, { type: 'progress', stage, current, total, message });

    try {
      await prisma.generationJob.update({
        where: { id: jobId },
        data: { status: 'running' },
      });
      emit(0, 0, outline.slides.length, '목차를 확인하고 있어요');

      const template = templates.get(templateId);
      emit(1, 0, outline.slides.length, '슬라이드 본문을 작성하고 있어요');

      const { doc, usage, model, repairs } = await composeDeck({
        outline,
        template,
        topic,
        tone,
        language,
        highQuality,
      });
      emit(1, doc.slides.length, doc.slides.length, `${doc.slides.length}장 작성 완료`);

      // 자산 매칭 (S07에서 실제 라이브러리 연결 — 그전까지는 통과)
      emit(2, 0, doc.slides.length, '이미지를 배치하고 있어요');
      const finalDoc = matchAssets ? await matchAssets(doc, template) : doc;

      emit(3, doc.slides.length, doc.slides.length, '마무리하고 있어요');
      await prisma.$transaction([
        prisma.deck.update({
          where: { id: job.deckId },
          data: { doc: finalDoc, status: 'ready', title: topic.slice(0, 120) },
        }),
        prisma.generationJob.update({
          where: { id: jobId },
          data: {
            status: 'succeeded',
            model,
            tokensIn: usage.input,
            tokensOut: usage.output,
            finishedAt: new Date(),
          },
        }),
      ]);

      logger.info({ jobId, deckId: job.deckId, repairs: repairs.length }, '덱 생성 완료');
      progress.publish(jobId, { type: 'done', deckId: job.deckId });
    } catch (err) {
      logger.error({ err, jobId }, '덱 생성 실패');
      // 크레딧 자동 환불 (§8.4)
      let refunded = false;
      try {
        if (job.creditsCharged > 0) {
          await credits.refund(job.userId, job.creditsCharged, { refType: 'job', refId: jobId });
          refunded = true;
        }
      } catch (refundErr) {
        logger.error({ err: refundErr, jobId }, '크레딧 환불 실패 — 수동 보정 필요');
      }
      await prisma.generationJob
        .update({
          where: { id: jobId },
          data: { status: 'failed', error: String(err.message ?? err), finishedAt: new Date() },
        })
        .catch(() => {});
      await prisma.deck
        .update({ where: { id: job.deckId }, data: { status: 'draft' } })
        .catch(() => {});
      progress.publish(jobId, {
        type: 'error',
        code: ErrorCodes.GENERATION_FAILED,
        message: '생성에 실패했습니다',
        refunded,
      });
    }
  }

  /** API 진입점 — 크레딧 선차감 후 잡 등록. 실패해도 크레딧이 새지 않도록 순서를 지킨다. */
  async function enqueueDeckGeneration({ user, outline, templateId, topic, options, queue }) {
    if (!templates.has(templateId)) {
      throw new AppError(ErrorCodes.TEMPLATE_NOT_FOUND, '템플릿을 찾을 수 없습니다', 404);
    }
    const cost = creditCostFor({ highQuality: options.highQuality });

    const deck = await prisma.deck.create({
      data: {
        userId: user.id,
        title: topic.slice(0, 120),
        templateId,
        doc: { version: 1, templateId, locale: options.language === 'en' ? 'en' : 'ko', slides: [] },
        status: 'generating',
      },
    });

    // 선차감 — 잔액 부족이면 여기서 402로 끊긴다 (덱은 정리)
    try {
      await credits.charge(user.id, cost, {
        reason: 'generation',
        refType: 'job',
      });
    } catch (err) {
      await prisma.deck.delete({ where: { id: deck.id } }).catch(() => {});
      throw err;
    }

    // 차감 이후 실패는 반드시 환불한다 — 여기서 새면 사용자 크레딧이 사라진다
    try {
      const job = await prisma.generationJob.create({
        data: {
          userId: user.id,
          deckId: deck.id,
          type: 'deck',
          status: 'queued',
          creditsCharged: cost,
          input: { outline, templateId, topic, ...options },
        },
      });
      await queue.add(job.id, {});
      return { jobId: job.id, deckId: deck.id, creditsCharged: cost };
    } catch (err) {
      logger.error({ err, userId: user.id }, '잡 등록 실패 — 크레딧 환불');
      await credits
        .refund(user.id, cost, { refType: 'job' })
        .catch((refundErr) => logger.error({ err: refundErr }, '환불 실패 — 수동 보정 필요'));
      await prisma.deck.delete({ where: { id: deck.id } }).catch(() => {});
      throw err;
    }
  }

  return { runJob, enqueueDeckGeneration };
}
