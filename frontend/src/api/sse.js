// SSE 클라이언트 (설계서 §10.2)
// - POST 스트림(아웃라인)은 EventSource가 지원하지 않아 fetch + ReadableStream으로 읽는다.
// - GET 스트림(생성 진행률)은 EventSource를 쓴다(자동 재연결).

/** POST로 SSE를 열고 `data:` 이벤트를 순서대로 콜백한다. */
export async function postSse(path, body, onEvent, { signal } = {}) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    let code = 'INTERNAL_ERROR';
    let message = '요청에 실패했습니다';
    try {
      const json = await res.json();
      code = json?.error?.code ?? code;
      message = json?.error?.message ?? message;
    } catch {
      // 봉투 없는 응답
    }
    const err = new Error(message);
    err.code = code;
    err.status = res.status;
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() ?? '';
    for (const chunk of chunks) {
      const line = chunk.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue; // 하트비트(': ping')
      onEvent(JSON.parse(line.slice(6)));
    }
  }
}

/** GET SSE 구독. 반환값을 호출하면 닫는다. */
export function subscribeSse(path, onEvent, onError) {
  const source = new EventSource(path, { withCredentials: true });
  source.onmessage = (e) => {
    try {
      onEvent(JSON.parse(e.data));
    } catch {
      // 파싱 불가 이벤트는 무시
    }
  };
  source.onerror = () => {
    // 서버가 스트림을 정상 종료해도 error가 뜬다 — 종료 이벤트 수신 여부는 호출측이 판단
    onError?.();
  };
  return () => source.close();
}
