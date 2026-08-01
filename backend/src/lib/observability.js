// 관측성 어댑터 (설계서 §15.4) — 키가 없으면 전부 no-op이라 개발·테스트가 막히지 않는다.
// 실 연동 절차는 docs/INTEGRATIONS.md §5.

/** 이메일 마스킹 — 감사 로그에 원문 PII를 남기지 않는다 (§14) */
export function maskEmail(email) {
  const value = String(email ?? '');
  const at = value.indexOf('@');
  if (at <= 0) return value ? '***' : '';
  const name = value.slice(0, at);
  const head = name.slice(0, Math.min(2, name.length));
  return `${head}${'*'.repeat(Math.max(1, name.length - head.length))}${value.slice(at)}`;
}

/** UUID는 앞 8자만 — 로그로 계정을 특정하기 어렵게 하되 추적은 가능하게 */
export function maskId(id) {
  const value = String(id ?? '');
  return value.length > 8 ? `${value.slice(0, 8)}…` : value;
}

/**
 * 감사 로그 (§11.7 결제 로그 1년 보관 · §14).
 * 돈·권한·인증에 관한 사건만 남긴다. 일반 요청 로그와 섞이지 않도록 `audit: true`를 붙인다.
 */
export function createAuditLog(logger) {
  const base = logger.child({ audit: true });
  return function audit(event, fields = {}) {
    const { email, userId, actorEmail, actorId, ...rest } = fields;
    base.info(
      {
        event,
        ...(email ? { email: maskEmail(email) } : {}),
        ...(userId ? { userId: maskId(userId) } : {}),
        ...(actorEmail ? { actorEmail: maskEmail(actorEmail) } : {}),
        ...(actorId ? { actorId: maskId(actorId) } : {}),
        ...rest,
      },
      `audit:${event}`
    );
  };
}

/** Sentry 어댑터 — DSN이 없으면 no-op. 패키지 미설치도 안전하게 통과한다. */
export function createErrorReporter(config, logger) {
  if (!config.SENTRY_DSN) {
    return { enabled: false, capture: () => {}, async close() {} };
  }

  let client = null;
  const ready = import('@sentry/node')
    .then((Sentry) => {
      Sentry.init({ dsn: config.SENTRY_DSN, environment: config.NODE_ENV, tracesSampleRate: 0 });
      client = Sentry;
      logger.info('Sentry 활성화');
    })
    .catch((err) => {
      // 키만 넣고 패키지를 안 깐 경우 — 앱을 죽이지 않고 안내만 남긴다
      logger.warn({ err: err.message }, 'SENTRY_DSN이 있지만 @sentry/node가 설치되어 있지 않습니다');
    });

  return {
    enabled: true,
    capture(error, context = {}) {
      ready.then(() => client?.captureException(error, { extra: context })).catch(() => {});
    },
    async close() {
      await ready.then(() => client?.close(2000)).catch(() => {});
    },
  };
}

/** PostHog 퍼널 이벤트 (§15.4) — 키가 없으면 no-op. HTTP 한 번이라 SDK를 붙이지 않는다. */
export function createAnalytics(config, logger) {
  if (!config.POSTHOG_KEY) {
    return { enabled: false, capture: () => {} };
  }
  const host = config.POSTHOG_HOST || 'https://app.posthog.com';
  return {
    enabled: true,
    capture(event, { distinctId, ...properties } = {}) {
      // 분석 이벤트가 요청을 지연시키면 안 된다 — 던지고 잊는다
      fetch(`${host}/capture/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: config.POSTHOG_KEY,
          event,
          distinct_id: distinctId ? maskId(distinctId) : 'anonymous',
          properties,
        }),
      }).catch((err) => logger.debug({ err: err.message }, 'PostHog 전송 실패'));
    },
  };
}

/** 텔레그램 알림 (§15.4) — console 모드는 로그로 출력한다 */
export function createNotifier(config, logger) {
  const live =
    config.TELEGRAM_MODE === 'live' && config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_CHAT_ID;

  return {
    mode: live ? 'live' : 'console',
    async send(text) {
      if (!live) {
        logger.info({ notify: true }, `[알림]\n${text}`);
        return { sent: false };
      }
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: config.TELEGRAM_CHAT_ID,
              text,
              parse_mode: 'HTML',
              disable_web_page_preview: true,
            }),
          }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { sent: true };
      } catch (err) {
        // 알림 실패가 잡을 실패시키면 안 된다 (알림은 부수 효과)
        logger.error({ err: err.message }, '텔레그램 알림 전송 실패');
        return { sent: false, error: err.message };
      }
    },
  };
}
