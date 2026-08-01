import { describe, it, expect } from 'vitest';
import { cn } from './utils.js';

describe('cn', () => {
  it('클래스를 병합한다', () => {
    expect(cn('a', 'b')).toBe('a b');
  });

  it('조건부 클래스를 처리한다', () => {
    const enabled = Boolean(0);
    expect(cn('a', enabled && 'b', { c: true, d: false })).toBe('a c');
  });

  it('충돌하는 Tailwind 유틸리티는 뒤가 이긴다', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });
});
