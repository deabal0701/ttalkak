import { AppError, ErrorCodes } from './errors.js';

/** zod 스키마로 요청 본문 검증 — 실패 시 VALIDATION_ERROR 400 (전 API 공통, 설계서 §14) */
export function parseBody(schema, body) {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.issues.map((i) => i.message).join(', '),
      400
    );
  }
  return parsed.data;
}
