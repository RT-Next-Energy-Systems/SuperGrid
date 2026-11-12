// Google OAuth 與 Calendar API 的最小客戶端（CAL）。只要求 calendar.app.created 權限：
// 只能管理 SuperGrid 自己建立的日曆，看不到使用者的其他日曆（NFR-4 最小權限）。
import { eq } from "drizzle-orm";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { integrationConnections } from "../db/schema-integrations.js";

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/calendar/v3";

export interface GoogleCredentials {
  refreshToken: string;
  email?: string;
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export class GoogleAuthError extends Error {}

export function authorizationUrl(cfg: GoogleOAuthConfig, state: string) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: `${CALENDAR_SCOPE} openid email`,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  }).toString();
  return url.toString();
}

export async function exchangeCode(cfg: GoogleOAuthConfig, code: string, fetchFn: typeof fetch = fetch) {
  const res = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new GoogleAuthError(`Token exchange failed (${res.status})`);
  const body = (await res.json()) as { refresh_token?: string; access_token: string; id_token?: string };
  if (!body.refresh_token) throw new GoogleAuthError("Google did not return a refresh token");
  let email: string | undefined;
  if (body.id_token) {
    try {
      const payload = JSON.parse(Buffer.from(body.id_token.split(".")[1] ?? "", "base64url").toString("utf8"));
      email = payload.email;
    } catch {
      // email 只用於顯示
    }
  }
  return { refreshToken: body.refresh_token, accessToken: body.access_token, email };
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

export class GoogleCalendarClient {
  constructor(
    private readonly connectionId: string,
    private readonly credentials: GoogleCredentials,
    private readonly oauth: Pick<GoogleOAuthConfig, "clientId" | "clientSecret">,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  static async forConnection(db: Db, cipher: Cipher, connectionId: string, oauth: Pick<GoogleOAuthConfig, "clientId" | "clientSecret">, fetchFn: typeof fetch = fetch) {
    const [conn] = await db.select().from(integrationConnections).where(eq(integrationConnections.id, connectionId));
    if (!conn) throw new GoogleAuthError("Google connection not found");
    return new GoogleCalendarClient(conn.id, cipher.decrypt<GoogleCredentials>(conn.credentialsEncrypted), oauth, fetchFn);
  }

  private async accessToken() {
    const cached = tokenCache.get(this.connectionId);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    const res = await this.fetchFn(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.oauth.clientId,
        client_secret: this.oauth.clientSecret,
        refresh_token: this.credentials.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    if (!res.ok) {
      tokenCache.delete(this.connectionId);
      // invalid_grant：授權被撤銷或過期，需要管理員重新連線（CAL-4）。
      throw new GoogleAuthError(`Google authorization expired (${res.status})`);
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    tokenCache.set(this.connectionId, { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 });
    return body.access_token;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
    const res = await this.fetchFn(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${await this.accessToken()}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) {
      tokenCache.delete(this.connectionId);
      throw new GoogleAuthError("Google rejected the access token");
    }
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as T) : null };
  }

  async createCalendar(summary: string, timeZone: string) {
    const res = await this.request<{ id: string }>("POST", "/calendars", { summary, timeZone });
    if (res.status >= 300 || !res.data) throw new Error(`Create calendar failed (${res.status})`);
    return res.data.id;
  }
}

export interface AllDayEvent {
  summary: string;
  description: string;
  date: string; // YYYY-MM-DD
  /** 寫入 extendedProperties，方便辨識與除錯。 */
  key: string;
}

function nextDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** 建立或更新全天事件；回傳 Google 事件 id。原事件被手動刪除時重新建立。 */
export async function upsertAllDayEvent(client: GoogleCalendarClient, calendarId: string, eventId: string | null, event: AllDayEvent) {
  const body = {
    summary: event.summary,
    description: event.description,
    start: { date: event.date },
    end: { date: nextDay(event.date) },
    extendedProperties: { private: { supergrid: event.key } },
    transparency: "transparent",
  };
  const cal = encodeURIComponent(calendarId);
  if (eventId) {
    const res = await client.request<{ id: string }>("PUT", `/calendars/${cal}/events/${encodeURIComponent(eventId)}`, body);
    if (res.status < 300 && res.data) return res.data.id;
    if (res.status !== 404 && res.status !== 410) throw new Error(`Update event failed (${res.status})`);
  }
  const res = await client.request<{ id: string }>("POST", `/calendars/${cal}/events`, body);
  if (res.status >= 300 || !res.data) throw new Error(`Create event failed (${res.status})`);
  return res.data.id;
}

export async function deleteEvent(client: GoogleCalendarClient, calendarId: string, eventId: string) {
  const res = await client.request("DELETE", `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
  if (res.status >= 300 && res.status !== 404 && res.status !== 410) throw new Error(`Delete event failed (${res.status})`);
}
