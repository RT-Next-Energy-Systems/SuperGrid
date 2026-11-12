// 提及成員（NTF-4）：文字中的 @<GitHub 帳號> 或 @<Email 帳號名稱>（@ 之前的部分）。
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";

const TOKEN = /(^|[^\w@.])@([A-Za-z0-9][A-Za-z0-9._-]{0,38})/g;

export function mentionTokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(TOKEN)) out.add(m[2]!.toLowerCase().replace(/[._-]+$/, ""));
  return out;
}

/** 回傳被提及、且仍啟用的成員 id。 */
export async function mentionedUserIds(db: Pick<Db, "select">, text: string, exclude: string[] = []): Promise<string[]> {
  const tokens = mentionTokens(text);
  if (tokens.size === 0) return [];
  const rows = await db.select({ id: users.id, email: users.email, login: users.githubLogin }).from(users).where(eq(users.isActive, true));
  return rows
    .filter((u) => !exclude.includes(u.id))
    .filter((u) => tokens.has(u.email.split("@")[0]!.toLowerCase()) || (u.login && tokens.has(u.login.toLowerCase())))
    .map((u) => u.id);
}

/** 新文字中新增的提及（舊文字已提及的不重複通知）。 */
export async function newlyMentioned(db: Pick<Db, "select">, before: string, after: string, exclude: string[] = []) {
  const now = await mentionedUserIds(db, after, exclude);
  if (now.length === 0) return [];
  const old = new Set(await mentionedUserIds(db, before, exclude));
  return now.filter((id) => !old.has(id));
}
