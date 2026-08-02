// 장식 도형 스타일 — 뷰어(SlideCanvas)와 에디터(SlideEditor)가 공유한다.
//
// 두 곳에 복사해 두면 한쪽만 고쳐진다. 실제로 그렇게 됐다(2026-08-02): 뷰어에만 opacity·frame을
// 반영해서 에디터에서만 옅은 원이 불투명한 원으로 보였다. 렌더러는 1벌이라는 §12.1 원칙을
// 스타일 계산까지 밀어 넣어 지킨다.
//
// 규칙은 PPTX 렌더러(backend/src/generation/render-pptx.js)와 일치해야 한다 —
// opacity → 도형 투명도, frame → noFill + 외곽선.
export function decorStyle(d, logicalW, logicalH) {
  const base = {
    position: 'absolute',
    left: `${d.x * logicalW}px`,
    top: `${d.y * logicalH}px`,
    width: `${d.w * logicalW}px`,
    height: `${d.h * logicalH}px`,
    opacity: d.opacity ?? 1,
    borderRadius: d.kind === 'circle' ? '9999px' : `${d.radius ?? 2}px`,
  };
  return d.kind === 'frame'
    ? { ...base, border: `2px solid var(--t-${d.color})` }
    : { ...base, background: `var(--t-${d.color})` };
}
