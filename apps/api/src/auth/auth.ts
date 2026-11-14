// Google 登入（AUTH-1），使用 better-auth（MIT，ADR 0010）。
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { accounts, sessions, users, verifications } from "../db/schema.js";
import { countActiveAdmins } from "../permissions/access.js";
import { grantAdminByEmail } from "../permissions/seed.js";
import { checkLogin } from "./access.js";

/** 已登入使用者。route 只依賴這個形狀，不直接依賴 better-auth。 */
export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  isActive: boolean;
  /** 目前的登入工作階段（AUTH-8）；測試用的假驗證可以省略。 */
  sessionId?: string;
}

export interface AuthService {
  /** 處理 /api/auth/* 的請求（登入、callback、登出、取得工作階段）。 */
  handler(request: Request): Promise<Response>;
  /** 依請求的 cookie 取得使用者；未登入時為 null。每次都查資料庫，停用立即生效。 */
  getUser(headers: Headers): Promise<CurrentUser | null>;
}

const LOGIN_DENIED_MESSAGE = {
  domain: "這個 Google 帳號不在允許登入的網域內。",
  inactive: "這個帳號已停用，需要管理員重新啟用。",
} as const;

export function createAuth(db: Db, config: Config) {
  const allowedDomains = config.AUTH_ALLOWED_EMAIL_DOMAINS;

  return betterAuth({
    baseURL: config.BETTER_AUTH_URL,
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [config.BETTER_AUTH_URL],
    // AUTH-8：Docker 與 Cloudflare Tunnel 後面，連線位址是代理的位址；依序採用這些標頭取得真實 IP。
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
      database: { generateId: "uuid" },
    },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    user: {
      additionalFields: {
        isActive: { type: "boolean", required: false, defaultValue: true, input: false },
      },
    },
    account: {
      // NFR-4：OAuth token 加密儲存。
      encryptOAuthTokens: true,
    },
    socialProviders: {
      google: {
        clientId: config.GOOGLE_CLIENT_ID,
        clientSecret: config.GOOGLE_CLIENT_SECRET,
        // 登入只要求基本資料（openid、email、profile，Google 不需要驗證、不顯示「未驗證應用程式」）。
        // CAL-2（ADR 0025）：日曆權限（calendar.events，敏感範圍）改在成員於個人設定按「連結」時才以 linkSocial 追加要求，
        // 並要求離線存取（refresh token）；token 由 better-auth 加密存在 accounts，日曆同步時以 getAccessToken 取用。
        // better-auth 登入時不會更新既有帳號的 scope，所以不能靠重新登入取得日曆權限。
        accessType: "offline",
        prompt: "select_account",
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const result = checkLogin({ email: user.email }, allowedDomains);
            if (!result.allowed) {
              throw new APIError("FORBIDDEN", { message: LOGIN_DENIED_MESSAGE[result.reason] });
            }
          },
          // 第一位管理員：INITIAL_ADMIN_EMAILS 中的人首次登入，且目前沒有任何管理員時。
          after: async (user) => {
            const emails = config.INITIAL_ADMIN_EMAILS;
            if (!emails.includes(user.email.toLowerCase())) return;
            if ((await countActiveAdmins(db)) > 0) return;
            await grantAdminByEmail(db, [user.email]);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [user] = await db
              .select({ email: users.email, isActive: users.isActive })
              .from(users)
              .where(eq(users.id, session.userId));
            if (!user) throw new APIError("UNAUTHORIZED");
            const result = checkLogin(user, allowedDomains);
            if (!result.allowed) {
              throw new APIError("FORBIDDEN", { message: LOGIN_DENIED_MESSAGE[result.reason] });
            }
          },
        },
      },
    },
  });
}

export function toAuthService(auth: ReturnType<typeof createAuth>): AuthService {
  return {
    handler: (request) => auth.handler(request),
    async getUser(headers) {
      const result = await auth.api.getSession({ headers });
      if (!result) return null;
      const { id, name, email, image, isActive } = result.user;
      return { id, name, email, image, isActive: isActive !== false, sessionId: result.session.id };
    },
  };
}
