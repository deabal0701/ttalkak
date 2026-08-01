<script setup>
// contentEditable 인라인 편집 (설계서 §12.1) — 한국어 IME 안전 처리가 핵심.
//
// IME 규칙: 조합 중(compositionstart~end)에는 절대 DOM을 다시 쓰지 않는다.
// Vue가 값을 되돌려 쓰면 조합이 끊기면서 "한글이 지워지거나 자음이 튀는" 증상이 생긴다.
// 그래서 값 반영은 blur/Enter 시점에만 하고, 입력 중에는 DOM을 그대로 둔다.
import { ref, watch, onMounted } from 'vue';

// contentEditable은 공백을 non-breaking space로 넣는다 — 저장 전 일반 공백으로 정규화
const NBSP = String.fromCharCode(0xa0);
const TRAILING_NEWLINES = /\n+$/;

const props = defineProps({
  modelValue: { type: String, default: '' },
  editable: { type: Boolean, default: true },
  multiline: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'enter', 'backspace-empty', 'tab']);

const el = ref(null);
const composing = ref(false);

function syncFromProp() {
  if (!el.value || composing.value) return;
  if (el.value.innerText !== props.modelValue) el.value.innerText = props.modelValue;
}

onMounted(syncFromProp);
watch(() => props.modelValue, syncFromProp);

function commit() {
  if (!el.value) return;
  const text = el.value.innerText.split(NBSP).join(' ').replace(TRAILING_NEWLINES, '');
  if (text !== props.modelValue) emit('update:modelValue', text);
}

function endComposition() {
  composing.value = false;
  commit();
}

function onKeydown(e) {
  // 조합 중 키는 브라우저/IME에 맡긴다 (keyCode 229 = IME 처리 중)
  if (composing.value || e.isComposing || e.keyCode === 229) return;

  if (e.key === 'Enter' && !props.multiline) {
    e.preventDefault();
    commit();
    emit('enter');
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    commit();
    emit('tab', { shift: e.shiftKey });
    return;
  }
  if (e.key === 'Backspace' && el.value.innerText.length === 0) {
    e.preventDefault();
    emit('backspace-empty');
  }
}
</script>

<template>
  <span
    ref="el"
    :contenteditable="editable"
    :data-placeholder="editable ? '내용을 입력하세요' : undefined"
    class="editable"
    spellcheck="false"
    @compositionstart="composing = true"
    @compositionend="endComposition"
    @blur="endComposition"
    @keydown="onKeydown"
  />
</template>

<style scoped>
.editable {
  display: block;
  min-height: 1em;
  outline: none;
  white-space: pre-wrap;
  word-break: keep-all;
  overflow-wrap: anywhere;
}
.editable[contenteditable='true']:empty::before {
  content: attr(data-placeholder);
  opacity: 0.35;
}
</style>
