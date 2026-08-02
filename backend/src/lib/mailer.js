import nodemailer from 'nodemailer';
import { AppError, ErrorCodes } from './errors.js';

// 메일 발송 어댑터 (MAIL_MODE):
//   console — 로그 출력 (개발 기본. 매직링크를 서버 로그에서 꺼내 쓴다)
//   smtp    — 표준 SMTP (Gmail 앱 비밀번호·사내 SMTP 등. STARTTLS 587 / TLS 465 자동)
//   live    — Resend 연동 자리 (운영 대량 발송·도메인 평판 관리용, INTEGRATIONS.md §2)
//
// Gmail 주의: 앱 비밀번호(2단계 인증 필수)로만 인증된다. 일 발송 한도 ~500통,
// 발신 주소는 해당 계정으로 고정 — 소규모·개발용으로 적합하고 운영 대량 발송은 Resend/SES 권장.

const magicLinkTemplate = (link) => ({
  subject: '딸깍 슬라이드 로그인 링크',
  text: `아래 링크로 로그인하세요 (15분 안에 만료됩니다):\n\n${link}\n\n본인이 요청하지 않았다면 이 메일을 무시하세요.`,
  html: `<!doctype html>
<div style="max-width:400px;margin:0 auto;padding:32px 24px;font-family:'Pretendard','Malgun Gothic',sans-serif;color:#1a1a2e">
  <p style="font-size:18px;font-weight:700;margin:0 0 4px">딸깍 <span style="color:#3E63DD">슬라이드</span></p>
  <p style="font-size:14px;line-height:1.6;margin:16px 0 20px">아래 버튼을 누르면 로그인됩니다.<br>링크는 <b>15분</b> 안에 만료되며 한 번만 쓸 수 있어요.</p>
  <a href="${link}" style="display:inline-block;background:#3E63DD;color:#fff;font-size:14px;font-weight:600;padding:10px 20px;border-radius:8px;text-decoration:none">로그인하기</a>
  <p style="font-size:12px;color:#6b7280;line-height:1.6;margin:20px 0 0">버튼이 동작하지 않으면 이 주소를 브라우저에 붙여넣으세요:<br><a href="${link}" style="color:#3E63DD;word-break:break-all">${link}</a></p>
  <p style="font-size:12px;color:#6b7280;margin:16px 0 0">본인이 요청하지 않았다면 이 메일을 무시하세요.</p>
</div>`,
});

export function createMailer(config, logger, { transport } = {}) {
  if (config.MAIL_MODE === 'console') {
    return {
      async sendMagicLink(to, link) {
        logger.info({ to, link }, '[MAIL console] 매직링크 발송');
      },
    };
  }

  if (config.MAIL_MODE === 'smtp') {
    // transport 주입은 테스트용 — 실사용은 config로 만든다
    const smtp =
      transport ??
      nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_PORT === 465, // 465=암시적 TLS, 587=STARTTLS(nodemailer가 자동 협상)
        auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
      });
    const from = config.MAIL_FROM || `딸깍 슬라이드 <${config.SMTP_USER}>`;

    return {
      async sendMagicLink(to, link) {
        const mail = magicLinkTemplate(link);
        try {
          const info = await smtp.sendMail({ from, to, ...mail });
          logger.info({ to, messageId: info.messageId }, '[MAIL smtp] 매직링크 발송');
        } catch (error) {
          // 원인(인증 실패·차단 등)은 로그에 남기되, 사용자에게는 봉투 규격의 일반 오류만 준다
          logger.error({ err: error, to }, '[MAIL smtp] 발송 실패');
          throw new AppError(ErrorCodes.INTERNAL_ERROR, '메일 발송에 실패했습니다', 502);
        }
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
