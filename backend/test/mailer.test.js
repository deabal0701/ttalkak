import { describe, it, expect, vi } from 'vitest';
import { createMailer } from '../src/lib/mailer.js';
import { loadConfig } from '../src/config/index.js';
import { AppError } from '../src/lib/errors.js';

// SMTP 메일러 — transport 주입으로 검증한다. 실제 발송 없음.

const logger = { info: vi.fn(), error: vi.fn() };
const smtpConfig = {
  MAIL_MODE: 'smtp',
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: 587,
  SMTP_USER: 'sender@example.com',
  SMTP_PASS: 'app-password',
  MAIL_FROM: '',
};

describe('SMTP 메일러', () => {
  it('매직링크를 제목·본문·발신자와 함께 보낸다', async () => {
    const sendMail = vi.fn(async () => ({ messageId: 'x' }));
    const mailer = createMailer(smtpConfig, logger, { transport: { sendMail } });
    await mailer.sendMagicLink('user@example.com', 'https://app/verify?token=abc');

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('user@example.com');
    expect(mail.from).toContain('sender@example.com'); // MAIL_FROM 미지정 → SMTP_USER 폴백
    expect(mail.subject).toContain('로그인');
    expect(mail.html).toContain('token=abc');
    expect(mail.text).toContain('token=abc'); // 플레인텍스트 폴백도 링크 포함
  });

  it('발송 실패는 원인 로그 + 봉투 규격의 502 AppError', async () => {
    const sendMail = vi.fn(async () => {
      throw new Error('535 auth failed');
    });
    const mailer = createMailer(smtpConfig, logger, { transport: { sendMail } });
    await expect(mailer.sendMagicLink('u@e.com', 'https://x')).rejects.toThrow(AppError);
    expect(logger.error).toHaveBeenCalled();
  });

  it('MAIL_FROM을 지정하면 그대로 쓴다', async () => {
    const sendMail = vi.fn(async () => ({ messageId: 'x' }));
    const mailer = createMailer(
      { ...smtpConfig, MAIL_FROM: '알림 <no-reply@ttalkak.io>' },
      logger,
      { transport: { sendMail } }
    );
    await mailer.sendMagicLink('u@e.com', 'https://x');
    expect(sendMail.mock.calls[0][0].from).toBe('알림 <no-reply@ttalkak.io>');
  });
});

describe('config — MAIL_MODE=smtp 검증', () => {
  const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

  it('접속 정보가 비면 기동을 막는다', () => {
    expect(() => loadConfig({ ...base, MAIL_MODE: 'smtp' })).toThrow(/SMTP_HOST/);
  });

  it('전부 채우면 통과하고 포트는 숫자가 된다', () => {
    const config = loadConfig({
      ...base,
      MAIL_MODE: 'smtp',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '587',
      SMTP_USER: 'a@b.c',
      SMTP_PASS: 'pw',
    });
    expect(config.SMTP_PORT).toBe(587);
  });
});
