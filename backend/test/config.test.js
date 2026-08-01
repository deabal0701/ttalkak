import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/config/index.js';

const baseEnv = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

describe('config 로더', () => {
  it('필수값만 있으면 안전한 기본값(mock 모드)으로 채운다', () => {
    const config = loadConfig(baseEnv);
    expect(config.PORT).toBe(3000);
    expect(config.AI_MODE).toBe('mock');
    expect(config.TOSS_MODE).toBe('mock');
    expect(config.MAIL_MODE).toBe('console');
    expect(config.QUEUE_MODE).toBe('inline');
  });

  it('DATABASE_URL이 없으면 실패한다', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('허용되지 않은 모드 값을 거부한다', () => {
    expect(() => loadConfig({ ...baseEnv, AI_MODE: 'real' })).toThrow(/환경변수 검증 실패/);
  });

  it('PORT를 숫자로 강제 변환한다', () => {
    expect(loadConfig({ ...baseEnv, PORT: '8080' }).PORT).toBe(8080);
  });

  // 세션 쿠키 Secure — 미지정이면 NODE_ENV를 따르고, 명시하면 그것이 이긴다.
  // TLS 없이 IP로 임시 운영할 때만 내리는 스위치라 기본 동작이 바뀌지 않는 것이 핵심이다.
  describe('COOKIE_SECURE', () => {
    const prodEnv = {
      ...baseEnv,
      NODE_ENV: 'production',
      QUEUE_MODE: 'redis',
      SESSION_SECRET: 'x'.repeat(32),
    };

    it('미지정이면 development에서 꺼진다', () => {
      expect(loadConfig(baseEnv).COOKIE_SECURE).toBe(false);
    });

    it('미지정이면 production에서 켜진다', () => {
      expect(loadConfig(prodEnv).COOKIE_SECURE).toBe(true);
    });

    it('production에서도 false를 명시하면 내려간다 (TLS 없는 임시 운영)', () => {
      expect(loadConfig({ ...prodEnv, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
    });

    it('development에서 true를 명시하면 올라간다', () => {
      expect(loadConfig({ ...baseEnv, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    });

    it('true/false 외의 값은 거부한다', () => {
      expect(() => loadConfig({ ...baseEnv, COOKIE_SECURE: 'yes' })).toThrow(/환경변수 검증 실패/);
    });
  });
});
