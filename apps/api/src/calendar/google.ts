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

/** 有時間的事件（日曆頁建立的個人事件推送到 Google，CAL-6）。 */
export interface TimedEvent {
  summary: string;
  description: string;
  location: string;
  /** 全天：YYYY-MM-DD（end 為最後一天，含）；有時間：ISO 字串。 */
  start: string;
  end: string;
  allDay: boolean;
  key: string;
}

/** 建立或更新事件（全天或有時間）；回傳 Google 事件 id。原事件被手動刪除時重新建立。 */
export async function upsertEvent(client: GoogleCalendarClient, calendarId: string, eventId: string | null, event: TimedEvent) {
  const body = {
    summary: event.summary,
    description: event.description,
    location: event.location || undefined,
    start: event.allDay ? { date: event.start } : { dateTime: event.start },
    end: event.allDay ? { date: nextDay(event.end) } : { dateTime: event.end },
    extendedProperties: { private: { supergrid: event.key } },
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

export interface GoogleEventItem {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  status?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
}

/**
 * 讀取本人 primary 日曆在區間內的事件（CAL-7，日曆頁的「Google」分類）。展開週期性事件、最多 250 筆；
 * SuperGrid 自己推上去的事件（extendedProperties.private.supergrid）略過，避免同一件事出現兩次。
 */
export async function listEvents(client: GoogleCalendarClient, calendarId: string, from: Date, to: Date): Promise<GoogleEventItem[]> {
  const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250" });
  const res = await client.request<{ items?: GoogleEventItem[] }>("GET", `/calendars/${encodeURIComponent(calendarId)}/events?${q}`);
  if (res.status >= 300) throw new Error(`List events failed (${res.status})`);
  return (res.data?.items ?? []).filter((e) => e.status !== "cancelled" && !e.extendedProperties?.private?.supergrid);
}

/** Google 全天事件的 end.date 是「隔天」（不含）；轉成最後一天（含）。 */
export function lastDay(endDate: string) {
  const d = new Date(`${endDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
