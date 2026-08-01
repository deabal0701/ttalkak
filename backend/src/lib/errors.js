// 에러 코드 체계 — 설계서 §10.2. 클라이언트가 분기 가능한 상수만 추가한다.
export const ErrorCodes = {
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  RATE_LIMITED: 'RATE_LIMITED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  INSUFFICIENT_CREDITS: 'INSUFFICIENT_CREDITS',
  DECK_VERSION_CONFLICT: 'DECK_VERSION_CONFLICT',
  JOB_NOT_FOUND: 'JOB_NOT_FOUND',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  TEMPLATE_NOT_FOUND: 'TEMPLATE_NOT_FOUND',
  DECK_NOT_FOUND: 'DECK_NOT_FOUND',
  GENERATION_FAILED: 'GENERATION_FAILED',
  PLAN_REQUIRED: 'PLAN_REQUIRED',
  SHARE_EXPIRED: 'SHARE_EXPIRED',
  INVALID_PASSWORD: 'INVALID_PASSWORD',
  OAUTH_NOT_CONFIGURED: 'OAUTH_NOT_CONFIGURED',
  OAUTH_FAILED: 'OAUTH_FAILED',
};

export class AppError extends Error {
  /**
   * @param {string} code ErrorCodes 상수
   * @param {string} message 사용자에게 보여줄 한국어 메시지
   * @param {number} statusCode HTTP 상태
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
  }
}
