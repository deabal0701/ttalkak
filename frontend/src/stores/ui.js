import { defineStore } from 'pinia';

// 마케팅 셸 ↔ 페이지 간 "primary CTA 1개" 조율 (디자인시스템 §12.0 — 뷰포트 동시 노출 기준).
// 페이지가 자체 primary CTA를 노출하는 동안 GNB CTA는 ghost로 물러선다.
// 랜딩은 히어로가 보이는 동안, 요금제는 페이지 전체에서 켠다.
export const useUiStore = defineStore('ui', {
  state: () => ({
    pageOwnsPrimary: false,
  }),
});
