// 以 better-auth 取得成員的 Google access token（過期時由它自動用 refresh token 更新）。
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { accounts } from "../db/schema.js";
import { GoogleAuthError, type TokenProvider } from "./google.js";

interface AccessTokenApi {
  api: { getAccessToken(input: { body: { accountId: string; userId: string } }): Promise<{ accessToken?: string } | null> };
}

export function authTokenProvider(auth: AccessTokenApi, db: Db): TokenProvider {
  return async (userId) => {
    try {
      const [account] = await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "google")));
      if (account) {
        const result = await auth.api.getAccessToken({ body: { accountId: account.id, userId } });
        if (result?.accessToken) return result.accessToken;
      }
    } catch {
      // 下方統一轉成授權失效
    }
    throw new GoogleAuthError("Google access token unavailable");
  };
}
