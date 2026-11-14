// Google Calendar API 的最小客戶端（CAL）。個人日曆（ADR 0022）：憑證是成員登入用的 Google 帳號，
// access token 由 better-auth 保管與更新（accounts 表），這裡只在呼叫時取用。
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const API = "https://www.googleapis.com/calendar/v3";

export class GoogleAuthError extends Error {}

/** 取得某位成員目前可用的 Google access token；授權失效時丟 GoogleAuthError。 */
export type TokenProvider = (userId: string) => Promise<string>;

export class GoogleCalendarClient {
  constructor(
    private readonly userId: string,
    private readonly tokenFor: TokenProvider,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
    const token = await this.tokenFor(this.userId);
    const res = await this.fetchFn(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 || res.status === 403) {
      const text = await res.text();
      // 403 可能是權限不足（沒有授予日曆權限）或配額；只有授權類才視為需要重新連結。
      if (res.status === 401 || /insufficient|forbidden|scope/i.test(text)) throw new GoogleAuthError(`Google rejected the access token (${res.status})`);
      return { status: res.status, data: null };
    }
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as T) : null };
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
