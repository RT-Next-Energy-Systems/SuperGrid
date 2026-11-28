// better-auth 的瀏覽器端（AUTH-1）。API 與前端同源（開發時經 Vite proxy）。
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();

export interface Me {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  level: number;
  permissions: string[];
}

export type MeResult = { status: "signed-in"; me: Me } | { status: "signed-out" } | { status: "error" };

export async function fetchMe(): Promise<MeResult> {
  try {
    const res = await fetch("/api/me", { credentials: "same-origin" });
    if (res.status === 401) return { status: "signed-out" };
    if (!res.ok) return { status: "error" };
    return { status: "signed-in", me: (await res.json()) as Me };
  } catch {
    return { status: "error" };
  }
}

/** 只接受站內路徑，避免登入後被導向其他網站。 */
export function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") && !value.startsWith("/login") ? value : "/";
}

/** 日曆事件權限（敏感範圍）；後端 calendar/google.ts 的 CALENDAR_SCOPE 同一個值。 */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

/**
 * 連結 Google 日曆（CAL-2、ADR 0025）：以目前登入的帳號追加日曆權限。
 * 一定要用 linkSocial：better-auth 的 signIn 不會更新既有帳號已存的 scope，重新登入拿不到日曆權限。
 * prompt=consent 確保 Google 回傳 refresh token（背景同步需要）；loginHint 讓 Google 直接選到同一個帳號。
 */
export async function linkGoogleCalendar(email: string, next = "/settings/account") {
  const dest = safeNext(next);
  const sep = dest.includes("?") ? "&" : "?";
  return authClient.linkSocial({
    provider: "google",
    scopes: [CALENDAR_SCOPE],
    callbackURL: `${dest}${sep}calendar=linked`,
    errorCallbackURL: `${dest}${sep}calendar=error`,
    loginHint: email,
    additionalParams: { prompt: "consent" },
  });
}

export function signInWithGoogle(next = "/") {
  return authClient.signIn.social({
    provider: "google",
    callbackURL: safeNext(next),
    errorCallbackURL: "/login?error=denied",
  });
}
