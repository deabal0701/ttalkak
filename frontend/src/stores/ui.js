import { defineStore } from 'pinia';

// 마케팅 셸 ↔ 랜딩 히어로 간 "primary CTA 1개" 조율 (디자인시스템 §12.0)
export const useUiStore = defineStore('ui', {
  state: () => ({
    heroVisible: false, // 히어로가 뷰포트에 보이면 GNB CTA는 ghost
  }),
});
