// Zulip 通道（NTF、ADR 0018）：用 REST API 以機器人身分發訊息到指定頻道（stream）與主題（topic）。
// 官方文件：POST /api/v1/messages（HTTP Basic：機器人 Email 與 API key）、GET /api/v1/users/me、GET /api/v1/get_stream_id。
// 不引入 zulip-js：只用到三個端點，直接用 fetch 比多一個相依套件簡單。
import type { Message } from "./messages.js";

export interface ZulipCredentials {
  siteUrl: string;
  botEmail: string;
  apiKey: string;
  stream: string;
  topic: string;
}

type Fetch = typeof fetch;

/** 只接受 https，且不能指向本機或雲端的中繼資料位址；回傳去掉路徑的網址（origin），不合法回傳 null。 */
export function normalizeSite(input: string): string | null {
  try {
    const u = new URL(input.trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host === "0.0.0.0" || host === "::1" || host === "[::1]") return null;
    if (/^127\./.test(host) || /^169\.254\./.test(host) || host === "metadata.google.internal") return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** 避免訊息內容意外觸發 Zulip 的提及（@**名字**、@**all**、@_**名字**、@*群組*）。 */
export function neutralizeMentions(text: string) {
  return text.replace(/@(_?\*)/g, "@​$1");
}

export function formatZulip(message: Message, maxLength = 8000): string {
  const body = `**${neutralizeMentions(message.title)}**\n${neutralizeMentions(message.text)}\n[開啟 SuperGrid](${message.url})`;
  return body.length > maxLength ? `${body.slice(0, maxLength - 1)}…` : body;
}

const auth = (c: ZulipCredentials) => `Basic ${Buffer.from(`${c.botEmail}:${c.apiKey}`).toString("base64")}`;

export function sendZulip(fetchFn: Fetch, c: ZulipCredentials, content: string) {
  return fetchFn(`${c.siteUrl}/api/v1/messages`, {
    method: "POST",
    headers: { authorization: auth(c), "content-type": "application/x-www-form-urlencoded" },
    // "stream" 在所有版本都能用（9.0 起也接受 "channel"）。
    body: new URLSearchParams({ type: "stream", to: c.stream, topic: c.topic, content }),
    signal: AbortSignal.timeout(10_000),
  });
}

export type ZulipCheck = { ok: true } | { ok: false; field: "siteUrl" | "botEmail" | "apiKey" | "stream"; status?: number };

/** 建立連線前驗證：網址是 Zulip、帳密正確、機器人看得到這個頻道。 */
export async function verifyZulip(fetchFn: Fetch, c: ZulipCredentials): Promise<ZulipCheck> {
  const headers = { authorization: auth(c) };
  const me = await fetchFn(`${c.siteUrl}/api/v1/users/me`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!me) return { ok: false, field: "siteUrl" };
  if (me.status === 401) return { ok: false, field: "apiKey", status: 401 };
  if (me.status === 404) return { ok: false, field: "siteUrl", status: 404 };
  if (!me.ok) return { ok: false, field: "siteUrl", status: me.status };
  const stream = await fetchFn(`${c.siteUrl}/api/v1/get_stream_id?${new URLSearchParams({ stream: c.stream })}`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!stream?.ok) return { ok: false, field: "stream", status: stream?.status };
  return { ok: true };
}
