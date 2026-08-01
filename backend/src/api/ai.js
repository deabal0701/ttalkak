import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { assertOwner } from '../plugins/auth.js';
import { EDIT_ACTIONS, clampEditResult } from '../generation/edit.js';

// AI 편집 API (설계서 §10.1) — 블록 수정 1크레딧 / 슬라이드 재생성 4크레딧.
// 크레딧은 성공 시에만 차감한다(동기 호출이라 선차감·환불보다 단순하고 안전하다).

export const EDIT_BLOCK_COST = 1;
export const REGENERATE_SLIDE_COST = 4;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const editSchema = z.object({
  deckId: z.string().regex(UUID_RE, '잘못된 문서 ID'),
  slideIndex: z.number().int().min(0),
  blockIndex: z.number().int().min(0),
  action: z.enum(Object.keys(EDIT_ACTIONS)),
});

const regenerateSchema = z.object({
  instruction: z.string().trim().max(300).optional(),
});

async function loadDeckFor(app, req, deckId) {
  const deck = await app.prisma.deck.findUnique({ where: { id: deckId } });
  if (!deck || deck.deletedAt) {
    throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
  }
  assertOwner(deck.userId, req.user);
  return deck;
}

/** 슬롯 제약 조회 — 블록 인덱스는 곧 슬롯 인덱스다 (§5 슬롯 순서 규칙) */
function constraintFor(template, slide, blockIndex) {
  const layout = template.layouts[slide.layout];
  const slot = layout?.slots?.[blockIndex];
  return { layout, slot, rule: slot ? layout.constraints?.[slot.name] : null };
}

export async function aiRoutes(app) {
  const { prisma, credits } = app;

  app.get('/api/ai/actions', async () => ({
    data: {
      actions: Object.entries(EDIT_ACTIONS).map(([id, a]) => ({ id, label: a.label })),
      costs: { editBlock: EDIT_BLOCK_COST, regenerateSlide: REGENERATE_SLIDE_COST },
    },
  }));

  /** 블록 텍스트 AI 수정 — 동기(Haiku) */
  app.post('/api/ai/edit-block', { preHandler: app.requireAuth }, async (req) => {
    await app.rateLimiters.generation(req.user.id);
    const { deckId, slideIndex, blockIndex, action } = parseBody(editSchema, req.body);

    const deck = await loadDeckFor(app, req, deckId);
    const slide = deck.doc?.slides?.[slideIndex];
    const block = slide?.blocks?.[blockIndex];
    if (!block) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '대상 블록을 찾을 수 없습니다', 400);
    }
    if (!['heading', 'subheading', 'paragraph', 'divider-title', 'bullets', 'quote'].includes(block.type)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '텍스트 블록만 수정할 수 있습니다', 400);
    }

    // 잔액 확인을 먼저 해 모델 호출 비용을 낭비하지 않는다
    if ((await credits.getBalance(req.user.id)) < EDIT_BLOCK_COST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_CREDITS, '크레딧이 부족합니다', 402);
    }

    const template = app.templates.get(deck.templateId);
    const { rule } = constraintFor(template, slide, blockIndex);
    const context = slide.blocks.find((b) => b.type === 'heading')?.text ?? '';

    const { result, usage } = await app.editBlock({ action, block, constraint: rule, context });
    const clamped = clampEditResult(result, block, rule);

    // 성공했을 때만 차감 — 실패 시 사용자는 아무 비용도 내지 않는다
    await credits.charge(req.user.id, EDIT_BLOCK_COST, { reason: 'generation', refType: 'job' });
    await prisma.generationJob.create({
      data: {
        userId: req.user.id,
        deckId: deck.id,
        type: 'edit',
        status: 'succeeded',
        input: { action, slideIndex, blockIndex },
        tokensIn: usage.input,
        tokensOut: usage.output,
        creditsCharged: EDIT_BLOCK_COST,
        finishedAt: new Date(),
      },
    });

    return {
      data: {
        block: { ...block, ...clamped },
        creditsCharged: EDIT_BLOCK_COST,
        balance: await credits.getBalance(req.user.id),
      },
    };
  });

  /** 슬라이드 1장 재생성 — 동기(Sonnet). 결과는 클라이언트가 문서에 반영 후 저장한다 */
  app.post(
    '/api/decks/:id/slides/:slideIndex/regenerate',
    { preHandler: app.requireAuth },
    async (req) => {
      await app.rateLimiters.generation(req.user.id);
      const { instruction } = parseBody(regenerateSchema, req.body ?? {});
      const slideIndex = Number(req.params.slideIndex);
      if (!Number.isInteger(slideIndex) || slideIndex < 0) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, '잘못된 슬라이드 번호입니다', 400);
      }

      const deck = await loadDeckFor(app, req, req.params.id);
      const target = deck.doc?.slides?.[slideIndex];
      if (!target) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, '대상 슬라이드를 찾을 수 없습니다', 400);
      }
      if ((await credits.getBalance(req.user.id)) < REGENERATE_SLIDE_COST) {
        throw new AppError(ErrorCodes.INSUFFICIENT_CREDITS, '크레딧이 부족합니다', 402);
      }

      const template = app.templates.get(deck.templateId);
      const { slide, usage } = await app.regenerateSlide({
        doc: deck.doc,
        slideIndex,
        template,
        topic: deck.title,
        instruction,
      });

      // 새 슬라이드의 이미지 블록에도 자산을 붙인다 (§7.2)
      const [withAssets] = (
        await app.matchAssets({ ...deck.doc, slides: [slide] }, template)
      ).slides;

      await credits.charge(req.user.id, REGENERATE_SLIDE_COST, {
        reason: 'generation',
        refType: 'job',
      });
      await prisma.generationJob.create({
        data: {
          userId: req.user.id,
          deckId: deck.id,
          type: 'slide',
          status: 'succeeded',
          input: { slideIndex, instruction: instruction ?? null },
          tokensIn: usage.input,
          tokensOut: usage.output,
          creditsCharged: REGENERATE_SLIDE_COST,
          finishedAt: new Date(),
        },
      });

      return {
        data: {
          slide: withAssets,
          creditsCharged: REGENERATE_SLIDE_COST,
          balance: await credits.getBalance(req.user.id),
        },
      };
    }
  );
}
