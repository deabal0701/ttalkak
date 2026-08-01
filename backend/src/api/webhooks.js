import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { safeEqual } from '../lib/crypto.js';

// 토스 웹훅 (설계서 §11.5).
// 원칙: 우리 시스템의 진실은 승인 API 응답이고, 웹훅은 **보정 수단**이다.
// 처리 순서 ① 서명 검증 → ② event_id UNIQUE insert(중복이면 즉시 200) → ③ 상태 반영 → ④ processed.

/** 우리가 실제로 읽는 필드만 타입을 강제하고 나머지는 통과시킨다 */
const paymentShape = z
  .object({
    orderId: z.string().max(200).optional(),
    status: z.string().max(40).optional(),
    paymentKey: z.string().max(200).optional(),
  })
  .passthrough();

const webhookBodySchema = z
  .object({
    eventId: z.string().max(200).optional(),
    data: paymentShape.optional(),
  })
  .merge(paymentShape);

/** 토스는 시크릿으로 서명한 HMAC-SHA256(base64)을 헤더로 보낸다 */
export function signPayload(rawBody, secret) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
}

export async function webhookRoutes(app) {
  const { prisma, config } = app;

  app.post(
    '/api/webhooks/toss',
    {
      // 서명 검증에는 원문 바이트가 필요하다 — 파싱된 객체를 다시 직렬화하면 서명이 깨진다
      preParsing: async (req, reply, payload) => {
        const chunks = [];
        for await (const chunk of payload) chunks.push(chunk);
        req.rawBody = Buffer.concat(chunks).toString('utf8');
        return Readable.from([req.rawBody]);
      },
    },
    async (req, reply) => {
      const secret = config.TOSS_WEBHOOK_SECRET;
      const signature = req.headers['tosspayments-webhook-signature'];

      // 시크릿이 설정된 경우에만 검증한다 — 미설정이면 개발 모드로 보고 통과(운영은 config가 강제)
      if (secret) {
        if (!signature || !safeEqual(signature, signPayload(req.rawBody ?? '', secret))) {
          req.log.warn('토스 웹훅 서명 불일치 — 폐기');
          return reply.status(401).send({
            error: { code: 'UNAUTHORIZED', message: '서명이 올바르지 않습니다' },
          });
        }
      }

      // 외부에서 들어오는 최고 위험 입력 — 형태를 먼저 좁힌다 (§14 전 API zod 검증).
      // 토스는 이벤트 종류마다 페이로드가 달라 passthrough로 두되, 우리가 읽는 필드만 타입을 강제한다.
      const parsed = webhookBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        req.log.warn({ issues: parsed.error.issues }, '토스 웹훅 페이로드 형식 이상 — 무시');
        return { data: { ignored: true } };
      }
      const body = parsed.data;
      // 이벤트 식별자 후보: 토스 페이로드는 이벤트 종류마다 형태가 달라 안전한 폴백을 둔다
      const eventId =
        body.eventId ??
        (body.data?.paymentKey && body.data?.status
          ? `${body.data.paymentKey}:${body.data.status}`
          : null) ??
        (body.paymentKey && body.status ? `${body.paymentKey}:${body.status}` : null);

      if (!eventId) {
        req.log.warn({ body }, '토스 웹훅에 식별자가 없어 무시');
        return { data: { ignored: true } };
      }

      // ② 멱등 — 같은 이벤트를 다시 받으면 여기서 끝난다 (§11.5)
      try {
        await prisma.webhookEvent.create({
          data: { provider: 'toss', eventId, payload: body, status: 'received' },
        });
      } catch (err) {
        if (err.code === 'P2002') {
          req.log.info({ eventId }, '토스 웹훅 중복 수신 — 무시');
          return { data: { duplicate: true } };
        }
        throw err;
      }

      try {
        const applied = await applyEvent(prisma, body, req.log);
        await prisma.webhookEvent.update({
          where: { eventId },
          data: { status: 'processed' },
        });
        return { data: { processed: true, ...applied } };
      } catch (err) {
        req.log.error({ err, eventId }, '토스 웹훅 처리 실패');
        await prisma.webhookEvent.update({ where: { eventId }, data: { status: 'failed' } });
        // 토스에 200을 돌려주지 않으면 재전송된다 — 재시도로 복구 가능한 상태이므로 500을 반환
        return reply
          .status(500)
          .send({ error: { code: 'INTERNAL_ERROR', message: '처리에 실패했습니다' } });
      }
    }
  );
}

/** 결제 상태 동기화 — 취소·실패 확정을 우리 기록에 반영한다 (§11.5 보정) */
async function applyEvent(prisma, body, logger) {
  const data = body.data ?? body;
  const orderId = data.orderId;
  const status = String(data.status ?? '').toUpperCase();
  if (!orderId) return { matched: false };

  const payment = await prisma.payment.findUnique({ where: { orderId } });
  if (!payment) {
    logger.info({ orderId }, '웹훅 대상 결제를 찾지 못함 — 무시');
    return { matched: false };
  }

  const mapped = {
    DONE: 'paid',
    CANCELED: 'canceled',
    PARTIAL_CANCELED: 'partial_refund',
    ABORTED: 'failed',
    EXPIRED: 'failed',
  }[status];
  if (!mapped || mapped === payment.status) return { matched: true, changed: false };

  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      status: mapped,
      ...(mapped === 'paid' && !payment.paidAt ? { paidAt: new Date() } : {}),
      ...(data.paymentKey && !payment.tossPaymentKey ? { tossPaymentKey: data.paymentKey } : {}),
    },
  });
  logger.info({ orderId, from: payment.status, to: mapped }, '웹훅으로 결제 상태 보정');
  return { matched: true, changed: true, status: mapped };
}
