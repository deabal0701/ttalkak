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
});
