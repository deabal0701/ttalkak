// 백엔드 API 클라이언트 — { data } / { error: { code, message } } 봉투 (설계서 §10)

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body, headers } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', '네트워크 연결을 확인해 주세요', 0);
  }

  let json = null;
  try {
    json = await res.json();
  } catch {
    // 봉투 없는 응답 (프록시 오류 등)
  }

  if (!res.ok) {
    const err = json?.error;
    throw new ApiError(err?.code ?? 'INTERNAL_ERROR', err?.message ?? '요청에 실패했습니다', res.status);
  }
  return json?.data;
}
