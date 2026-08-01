import { defineStore } from 'pinia';
import { api, ApiError } from '@/api/client.js';

// 에디터 덱 상태 (설계서 §12) — 원본 doc + 선택 상태 + undo/redo 명령 스택 + 자동 저장.

const AUTOSAVE_DEBOUNCE_MS = 2000; // §12.3
const UNDO_LIMIT = 100; // §12.1
const OFFLINE_KEY = (id) => `ttalkak:deck-backup:${id}`;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export const useDeckStore = defineStore('deck', {
  state: () => ({
    id: null,
    title: '',
    templateId: '',
    doc: null,
    version: 0,
    template: null, // 렌더러용 전체 정의
    activeIndex: 0,
    selectedBlock: null, // 블록 인덱스 (없으면 슬라이드 단위 선택)
    saveState: 'saved', // saved | saving | offline | conflict
    loading: true,
    error: '',
    undoStack: [],
    redoStack: [],
    saveTimer: null,
    dirty: false,
  }),
  getters: {
    slides: (s) => s.doc?.slides ?? [],
    activeSlide: (s) => s.doc?.slides?.[s.activeIndex] ?? null,
    activeLayout: (s) => s.template?.layouts?.[s.doc?.slides?.[s.activeIndex]?.layout] ?? null,
    canUndo: (s) => s.undoStack.length > 0,
    canRedo: (s) => s.redoStack.length > 0,
  },
  actions: {
    async load(id) {
      this.loading = true;
      this.error = '';
      try {
        const deck = await api(`/api/decks/${id}`);
        this.id = deck.id;
        this.title = deck.title;
        this.templateId = deck.templateId;
        this.doc = deck.doc;
        this.version = deck.version;
        this.template = await api(`/api/templates/${deck.templateId}`);
        this.activeIndex = 0;
        this.undoStack = [];
        this.redoStack = [];
        this.saveState = 'saved';
        this.restoreOfflineBackup();
      } catch (err) {
        this.error = err.message ?? '문서를 불러오지 못했습니다';
      } finally {
        this.loading = false;
      }
    },

    /** 모든 편집은 이 함수를 거친다 — undo 스냅샷 + 자동 저장 예약 */
    commit(mutate) {
      if (!this.doc) return;
      this.undoStack.push(clone(this.doc));
      if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
      this.redoStack = [];
      mutate(this.doc);
      this.dirty = true;
      this.scheduleSave();
    },

    undo() {
      if (!this.undoStack.length) return;
      this.redoStack.push(clone(this.doc));
      this.doc = this.undoStack.pop();
      this.clampActive();
      this.dirty = true;
      this.scheduleSave();
    },
    redo() {
      if (!this.redoStack.length) return;
      this.undoStack.push(clone(this.doc));
      this.doc = this.redoStack.pop();
      this.clampActive();
      this.dirty = true;
      this.scheduleSave();
    },
    clampActive() {
      this.activeIndex = Math.min(this.activeIndex, Math.max(0, this.slides.length - 1));
      this.selectedBlock = null;
    },

    // ---- 블록 편집 ----
    setBlockText(blockIndex, text) {
      const current = this.activeSlide?.blocks?.[blockIndex];
      if (!current || current.text === text) return;
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].blocks[blockIndex].text = text;
      });
    },
    setBulletText(blockIndex, itemIndex, text) {
      const item = this.activeSlide?.blocks?.[blockIndex]?.items?.[itemIndex];
      if (!item || item.text === text) return;
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].blocks[blockIndex].items[itemIndex].text = text;
      });
    },
    addBullet(blockIndex, itemIndex) {
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].blocks[blockIndex].items.splice(itemIndex + 1, 0, {
          text: '',
          level: doc.slides[slideIndex].blocks[blockIndex].items[itemIndex]?.level ?? 0,
        });
      });
    },
    removeBullet(blockIndex, itemIndex) {
      const items = this.activeSlide?.blocks?.[blockIndex]?.items;
      if (!items || items.length <= 1) return;
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].blocks[blockIndex].items.splice(itemIndex, 1);
      });
    },
    indentBullet(blockIndex, itemIndex, delta) {
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        const item = doc.slides[slideIndex].blocks[blockIndex].items[itemIndex];
        item.level = Math.max(0, Math.min(2, (item.level ?? 0) + delta));
      });
    },
    setNotes(text) {
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].notes = text;
      });
    },
    /** AI 수정 결과를 블록에 반영 (서버가 제약 절삭까지 마친 값) */
    applyEditedBlock(blockIndex, block) {
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].blocks[blockIndex] = block;
      });
    },
    /** 재생성된 슬라이드로 교체 */
    replaceSlide(index, slide) {
      this.commit((doc) => {
        doc.slides[index] = slide;
      });
    },
    replaceImage(blockIndex, asset) {
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        const block = doc.slides[slideIndex].blocks[blockIndex];
        block.assetId = asset.id;
        block.src = asset.src;
        block.source = asset.source ?? 'library';
      });
    },
    setImageAlt(blockIndex, alt) {
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        doc.slides[slideIndex].blocks[blockIndex].alt = alt;
      });
    },

    // ---- 슬라이드 편집 ----
    addSlide(layoutId) {
      const layout = this.template?.layouts?.[layoutId];
      if (!layout) return;
      const blocks = layout.slots.map((slot) => {
        if (slot.type === 'bullets') return { type: 'bullets', items: [{ text: '', level: 0 }] };
        if (slot.type === 'image' || slot.type === 'icon') {
          return { type: slot.type, alt: '', tags: [], source: 'library' };
        }
        if (slot.type === 'quote') return { type: 'quote', text: '', cite: '' };
        return { type: slot.type, text: '' };
      });
      const at = this.activeIndex + 1;
      this.commit((doc) => {
        doc.slides.splice(at, 0, { layout: layoutId, blocks, notes: '' });
      });
      this.activeIndex = at;
      this.selectedBlock = null;
    },
    deleteSlide(index) {
      if (this.slides.length <= 1) return;
      this.commit((doc) => {
        doc.slides.splice(index, 1);
      });
      this.clampActive();
    },
    duplicateSlide(index) {
      const copy = clone(this.slides[index]);
      this.commit((doc) => {
        doc.slides.splice(index + 1, 0, copy);
      });
      this.activeIndex = index + 1;
    },
    moveSlide(from, to) {
      if (to < 0 || to >= this.slides.length || from === to) return;
      this.commit((doc) => {
        const [item] = doc.slides.splice(from, 1);
        doc.slides.splice(to, 0, item);
      });
      this.activeIndex = to;
    },
    changeLayout(layoutId) {
      const layout = this.template?.layouts?.[layoutId];
      if (!layout) return;
      const slideIndex = this.activeIndex;
      this.commit((doc) => {
        const slide = doc.slides[slideIndex];
        // 같은 타입의 기존 블록을 순서대로 재사용하고, 모자라면 빈 블록을 만든다
        const pool = [...slide.blocks];
        slide.blocks = layout.slots.map((slot) => {
          const idx = pool.findIndex((b) => b.type === slot.type);
          if (idx >= 0) return pool.splice(idx, 1)[0];
          if (slot.type === 'bullets') return { type: 'bullets', items: [{ text: '', level: 0 }] };
          if (slot.type === 'image' || slot.type === 'icon') {
            return { type: slot.type, alt: '', tags: [], source: 'library' };
          }
          if (slot.type === 'quote') return { type: 'quote', text: '', cite: '' };
          return { type: slot.type, text: '' };
        });
        slide.layout = layoutId;
      });
      this.selectedBlock = null;
    },

    async setTitle(title) {
      if (!title.trim() || title === this.title) return;
      this.title = title.trim();
      this.dirty = true;
      this.scheduleSave();
    },

    // ---- 저장 ----
    scheduleSave() {
      this.backupOffline();
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.save(), AUTOSAVE_DEBOUNCE_MS);
    },
    async save() {
      if (!this.dirty || !this.id || this.saveState === 'conflict') return;
      this.saveState = 'saving';
      try {
        const data = await api(`/api/decks/${this.id}`, {
          method: 'PATCH',
          headers: { 'If-Match': String(this.version) },
          body: { title: this.title, doc: this.doc },
        });
        this.version = data.version;
        this.dirty = false;
        this.saveState = 'saved';
        this.clearOfflineBackup();
      } catch (err) {
        if (err instanceof ApiError && err.code === 'DECK_VERSION_CONFLICT') {
          this.saveState = 'conflict';
        } else {
          // 네트워크 오류 등 — 로컬 백업을 유지하고 재시도 여지를 남긴다
          this.saveState = 'offline';
        }
      }
    },
    async flush() {
      clearTimeout(this.saveTimer);
      if (this.dirty) await this.save();
    },

    // ---- 오프라인 백업 (§12.3) ----
    backupOffline() {
      try {
        localStorage.setItem(
          OFFLINE_KEY(this.id),
          JSON.stringify({ doc: this.doc, title: this.title, version: this.version, at: Date.now() })
        );
      } catch {
        // 저장 불가 — 백업만 생략
      }
    },
    clearOfflineBackup() {
      try {
        localStorage.removeItem(OFFLINE_KEY(this.id));
      } catch {
        // 무시
      }
    },
    restoreOfflineBackup() {
      try {
        const raw = localStorage.getItem(OFFLINE_KEY(this.id));
        if (!raw) return;
        const backup = JSON.parse(raw);
        // 서버가 더 최신이면 백업을 버린다
        if (backup.version < this.version) {
          this.clearOfflineBackup();
          return;
        }
        this.doc = backup.doc;
        this.title = backup.title;
        this.dirty = true;
        this.saveState = 'offline';
      } catch {
        // 손상된 백업 무시
      }
    },
  },
});
