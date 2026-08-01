import crypto from 'node:crypto';
import { AppError, ErrorCodes } from './errors.js';

// 토스페이먼츠 어댑터 (설계서 §11).
// mock: 빌링키 발급·승인·취소를 결정적으로 시뮬레이션 — 실패 주입까지 지원(더닝 테스트 재료).
// live: §11.2 실 API 경로. 카드 정보는 서버를 경유하지 않으므로 여기서 다루는 건 authKey/billingKey뿐.

const API_BASE = 'https://api.tosspayments.com';
const TIMEOUT_MS = 20_000;

/** mock 모드 실패 주입 규칙 — 테스트가 카드 번호 대신 customerKey/사유로 실패를 만든다 */
export const MOCK_FAIL_PREFIX = 'fail-';

function basicAuth(secretKey) {
  // 토스는 시크릿 키를 사용자명으로, 비밀번호는 빈 값으로 쓰는 Basic 인증
  return `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`;
}

/** 결정적 mock 식별자 — 같은 입력이면 같은 값이 나와 재현 가능한 테스트가 된다 */
function mockId(prefix, seed) {
  const hash = crypto.createHash('sha256').update(String(seed)).digest('base64url');
  return `${prefix}_${hash.slice(0, 20)}`;
}

function tossError(body, fallback) {
  const message = body?.message ?? fallback;
  const code = body?.code ?? 'TOSS_ERROR';
  const err = new AppError(ErrorCodes.PAYMENT_FAILED, message, 402);
  err.tossCode = code;
  return err;
}

export function createTossClient(config, logger) {
  const live = config.TOSS_MODE === 'live';

  async function call(path, body, { method = 'POST' } = {}) {
    if (!config.TOSS_SECRET_KEY) {
      throw new AppError(
        ErrorCodes.INTERNAL_ERROR,
        'TOSS_SECRET_KEY가 설정되지 않았습니다 (docs/INTEGRATIONS.md 참조)',
        500
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: {
          Authorization: basicAuth(config.TOSS_SECRET_KEY),
          'Content-Type': 'application/json',
          // 승인 API는 멱등키를 지원한다 — 네트워크 재시도가 이중 결제가 되지 않게 (§11.3)
          ...(body?.orderId ? { 'Idempotency-Key': body.orderId } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      logger.error({ err, path }, '토스 API 호출 실패');
      throw new AppError(ErrorCodes.PAYMENT_FAILED, '결제사 응답을 받지 못했습니다', 502);
    } finally {
      clearTimeout(timer);
    }

    const json = await res.json().catch(() => null);
    if (!res.ok) {
      logger.warn({ path, status: res.status, code: json?.code }, '토스 API 오류 응답');
      throw tossError(json, '결제에 실패했습니다');
    }
    return json;
  }

  return {
    mode: config.TOSS_MODE,
    isLive: () => live,

    /**
     * authKey → billingKey 교환 (§11.2). 카드 등록창을 통과한 뒤 한 번만 호출된다.
     * @returns {Promise<{billingKey: string, cardSummary: string}>}
     */
    async issueBillingKey({ authKey, customerKey }) {
      if (!live) {
        if (String(authKey).startsWith(MOCK_FAIL_PREFIX)) {
          throw tossError({ code: 'INVALID_AUTH_KEY' }, '카드 등록에 실패했습니다');
        }
        return {
          billingKey: mockId('bkey', `${customerKey}:${authKey}`),
          cardSummary: '토스뱅크 ****4242',
        };
      }
      const data = await call('/v1/billing/authorizations/issue', { authKey, customerKey });
      const card = data.card ?? {};
      return {
        billingKey: data.billingKey,
        cardSummary: `${card.issuerCode ?? card.company ?? '카드'} ****${card.number?.slice(-4) ?? '****'}`,
      };
    },

    /**
     * 빌링키 승인 = 실제 청구 (§11.3). orderId가 멱등 키다.
     * @returns {Promise<{paymentKey: string, approvedAt: string, receiptUrl: string}>}
     */
    async chargeBillingKey({ billingKey, customerKey, orderId, orderName, amount }) {
      if (!live) {
        // 실패 주입: 실패시킬 결제는 orderId에 표식을 넣어 호출한다 (더닝 시나리오 재료)
        if (String(orderId).includes(MOCK_FAIL_PREFIX)) {
          throw tossError({ code: 'REJECT_CARD_COMPANY' }, '카드사에서 승인을 거절했습니다');
        }
        return {
          paymentKey: mockId('pay', orderId),
          approvedAt: new Date().toISOString(),
          receiptUrl: `https://mock.tosspayments.com/receipt/${mockId('rcpt', orderId)}`,
        };
      }
      const data = await call(`/v1/billing/${billingKey}`, {
        customerKey,
        orderId,
        orderName,
        amount,
      });
      return {
        paymentKey: data.paymentKey,
        approvedAt: data.approvedAt,
        receiptUrl: data.receipt?.url ?? '',
      };
    },

    /** 결제 취소·환불 (§11.6). cancelAmount 미지정이면 전액. */
    async cancelPayment({ paymentKey, reason, cancelAmount }) {
      if (!live) {
        if (String(paymentKey).includes(MOCK_FAIL_PREFIX)) {
          throw tossError({ code: 'ALREADY_CANCELED' }, '이미 취소된 결제입니다');
        }
        return { canceledAt: new Date().toISOString(), cancelAmount: cancelAmount ?? null };
      }
      const data = await call(`/v1/payments/${paymentKey}/cancel`, {
        cancelReason: reason,
        ...(cancelAmount ? { cancelAmount } : {}),
      });
      const last = data.cancels?.[data.cancels.length - 1];
      return { canceledAt: last?.canceledAt ?? new Date().toISOString(), cancelAmount: last?.cancelAmount };
    },

    /** 대사(reconciliation)용 결제 조회 — 웹훅 유실 대비 (§11.5) */
    async getPaymentByOrderId(orderId) {
      if (!live) {
        return String(orderId).includes(MOCK_FAIL_PREFIX)
          ? { status: 'ABORTED', orderId }
          : { status: 'DONE', orderId, paymentKey: mockId('pay', orderId) };
      }
      return call(`/v1/payments/orders/${encodeURIComponent(orderId)}`, null, { method: 'GET' });
    },
  };
}
