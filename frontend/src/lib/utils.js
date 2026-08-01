import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Tailwind 클래스 병합 헬퍼 — shadcn-vue 컴포넌트 공통 사용 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
