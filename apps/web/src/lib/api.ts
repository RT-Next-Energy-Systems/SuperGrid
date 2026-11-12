// API 呼叫的共用處理。失敗時回傳伺服器的錯誤碼，由畫面對應到字串表。

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: ApiError };

export interface ApiError {
  error: string;
  keys?: string[];
  permissions?: string[];
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: json as T };
    return { ok: false, status: res.status, error: json as ApiError };
  } catch {
    return { ok: false, status: 0, error: { error: "network" } };
  }
}
