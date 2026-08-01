import { defineStore } from 'pinia';
import { api } from '@/api/client.js';
import { postSse, subscribeSse } from '@/api/sse.js';

// 생성 위저드 상태 (디자인시스템 §12.2) — 3스텝 + 생성 진행률.
// 비회원 아웃라인은 localStorage에 보존했다가 가입 후 이어서 진행한다.

const DRAFT_KEY = 'ttalkak:wizard-draft';

export const useWizardStore = defineStore('wizard', {
  state: () => ({
    step: 1,
    topic: '',
    slideCount: 12,
    tone: 'report',
    language: 'ko',
    highQuality: false,
    templateId: '',
    // 참고자료 요약 (계획서 §4.2) — { label, kind, topic, summary, keyPoints, sourceText, chars }
    source: null,
    outline: [], // [{ title, summary }]
    outlineLoading: false,
    outlineError: '',
    // 생성 진행
    jobId: null,
    deckId: null,
    stage: 0,
    current: 0,
    total: 0,
    progressMessage: '',
    generateError: '',
    generating: false,
    unsubscribe: null,
  }),
  getters: {
    creditCost: (s) => (s.highQuality ? 60 : 40),
    canGenerate: (s) => s.outline.length > 0 && Boolean(s.templateId),
  },
  actions: {
    saveDraft() {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            topic: this.topic,
            slideCount: this.slideCount,
            tone: this.tone,
            language: this.language,
            templateId: this.templateId,
            outline: this.outline,
            source: this.source,
          })
        );
      } catch {
        // 스토리지 사용 불가 — 초안 보존만 생략
      }
    },
    restoreDraft() {
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return false;
        Object.assign(this, JSON.parse(raw));
        return this.outline.length > 0;
      } catch {
        return false;
      }
    },
    clearDraft() {
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // 무시
      }
    },

    async requestOutline() {
      this.outlineLoading = true;
      this.outlineError = '';
      this.outline = [];
      try {
        await postSse(
          '/api/outlines',
          {
            topic: this.topic.trim(),
            slideCount: this.slideCount,
            tone: this.tone,
            language: this.language,
            ...(this.source?.sourceText ? { sourceText: this.source.sourceText } : {}),
          },
          (event) => {
            if (event.type === 'slide') this.outline.push(event.slide);
            else if (event.type === 'done') this.outline = event.outline.slides;
            else if (event.type === 'error') this.outlineError = event.message;
          }
        );
      } catch (err) {
        this.outlineError =
          err.code === 'RATE_LIMITED'
            ? '무료 아웃라인 한도를 모두 사용했어요. 가입하면 계속할 수 있어요.'
            : (err.message ?? '아웃라인 생성에 실패했습니다');
      } finally {
        this.outlineLoading = false;
      }
    },

    // ---- 아웃라인 편집 ----
    updateTitle(index, title) {
      this.outline[index].title = title;
    },
    move(index, delta) {
      const to = index + delta;
      if (to < 0 || to >= this.outline.length) return;
      const [item] = this.outline.splice(index, 1);
      this.outline.splice(to, 0, item);
    },
    remove(index) {
      this.outline.splice(index, 1);
    },
    addSlide() {
      this.outline.push({ title: '새 슬라이드', summary: '' });
    },

    async startGeneration() {
      this.generating = true;
      this.generateError = '';
      this.stage = 0;
      this.current = 0;
      this.total = this.outline.length;
      this.progressMessage = '생성을 준비하고 있어요';
      try {
        const data = await api('/api/generations', {
          method: 'POST',
          body: {
            topic: this.topic.trim(),
            templateId: this.templateId,
            outline: { slides: this.outline },
            options: { tone: this.tone, language: this.language, highQuality: this.highQuality },
          },
        });
        this.jobId = data.jobId;
        this.deckId = data.deckId;
        this.subscribeProgress(data.jobId);
        return data;
      } catch (err) {
        this.generating = false;
        this.generateError = err.message ?? '생성 요청에 실패했습니다';
        throw err;
      }
    },

    subscribeProgress(jobId) {
      this.unsubscribe?.();
      this.unsubscribe = subscribeSse(`/api/generations/${jobId}/events`, (event) => {
        if (event.type === 'progress') {
          this.stage = event.stage;
          this.current = event.current;
          this.total = event.total || this.total;
          this.progressMessage = event.message;
        } else if (event.type === 'done') {
          this.deckId = event.deckId;
          this.generating = false;
          this.clearDraft();
          this.unsubscribe?.();
        } else if (event.type === 'error') {
          this.generating = false;
          this.generateError = event.refunded
            ? '생성에 실패했어요. 크레딧은 자동 환불되었습니다.'
            : '생성에 실패했어요. 잠시 후 다시 시도해 주세요.';
          this.unsubscribe?.();
        }
      });
    },

    reset() {
      this.unsubscribe?.();
      this.$reset();
    },
  },
});
