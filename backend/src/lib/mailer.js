import { AppError, ErrorCodes } from './errors.js';

// 메일 발송 어댑터 — MAIL_MODE=console은 로그 출력(개발), live는 Resend 연동(개발주 작업, INTEGRATIONS.md).

export function createMailer(config, logger) {
  if (config.MAIL_MODE === 'console') {
    return {
      async sendMagicLink(to, link) {
        logger.info({ to, link }, '[MAIL console] 매직링크 발송');
      },
    };
  }
  return {
    async sendMagicLink() {
      // live 모드 구현은 Resend 키 등록 후 — docs/INTEGRATIONS.md 참조
      throw new AppError(
        ErrorCodes.INTERNAL_ERROR,
        'MAIL_MODE=live는 아직 구성되지 않았습니다 (INTEGRATIONS.md 참조)',
        500
      );
    },
  };
}
