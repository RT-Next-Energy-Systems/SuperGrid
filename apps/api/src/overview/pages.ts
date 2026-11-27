// 總覽用的知識庫頁面可見性：空間權限（專案空間跟著專案）∩ 單頁權限（page-access）。
// 總覽的捷徑、置頂公告、近期活動只能顯示「這位成員看得到」的頁面。
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { kbPages, kbSpaces } from "../db/schema-kb.js";
import { viewableIds } from "../kb/page-access.js";
import type { Access } from "../permissions/rules.js";

export interface VisiblePage {
  id: string;
  title: string;
  kind: string;
  icon: string | null;
  projectId: string | null;
  updatedAt: Date;
}

/** 傳入頁面 id，回傳看得到的頁面（保留未在清單的頁面為「看不到」，不洩漏標題）。 */
export async function visiblePages(db: Db, actor: { id: string; access: Pick<Access, "permissions"> }, ids: string[], visibleProjectIds: ReadonlySet<string>) {
  const out = new Map<string, VisiblePage>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return out;
  const rows = await db
    .select({ id: kbPages.id, title: kbPages.title, kind: kbPages.kind, icon: kbPages.icon, updatedAt: kbPages.updatedAt, spaceKind: kbSpaces.kind, projectId: kbSpaces.projectId })
    .from(kbPages)
    .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
    .where(and(inArray(kbPages.id, unique), isNull(kbPages.deletedAt)));
  const inSpace = rows.filter((r) => r.spaceKind === "team" || (r.projectId !== null && visibleProjectIds.has(r.projectId)));
  const allowed = await viewableIds(db, actor, inSpace.map((r) => r.id));
  for (const r of inSpace) if (allowed.has(r.id)) out.set(r.id, { id: r.id, title: r.title, kind: r.kind, icon: r.icon, projectId: r.projectId, updatedAt: r.updatedAt });
  return out;
}
