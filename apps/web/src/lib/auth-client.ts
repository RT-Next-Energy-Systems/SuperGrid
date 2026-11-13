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
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/login") ? value : "/";
}

export function signInWithGoogle(next = "/") {
  return authClient.signIn.social({
    provider: "google",
    callbackURL: safeNext(next),
    errorCallbackURL: "/login?error=denied",
  });
}
