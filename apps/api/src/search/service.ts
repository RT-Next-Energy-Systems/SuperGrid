// 全站搜尋（OVR-5、ADR 0034）：任務（含他人的與已完成的）、Pull request、知識庫頁面、資料庫列。
// 比對 = 子字串（ilike，中文與短字串都可，三個字以上走 pg_trgm 的 GIN 索引）加上 pg_trgm 的相似度（`%`，容許打錯字）；
// 排序：標題直接包含關鍵字的在前，其次是相似度，最後是最近更新。
// 權限在 SQL 的 where 子句先過濾（可見的專案、可見的空間），不在應用層事後過濾；每組有筆數上限。
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { kbPages } from "../db/schema-kb.js";
import { pullRequests } from "../db/schema-integrations.js";
import { repos, workItems } from "../db/schema.js";
import { viewableIds } from "../kb/page-access.js";
import { type KbActor, listSpaces } from "../kb/service.js";
import { visibleProjectIds } from "../overview/routes.js";

export const SEARCH_LIMIT = 8;

/** ilike 的萬用字元要跳脫，否則搜尋 `%` 或 `_` 會命中全部。 */
export function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function searchAll(db: Db, actor: KbActor, rawQuery: string, limit = SEARCH_LIMIT) {
  const q = rawQuery.trim().slice(0, 100);
  if (!q) return { tasks: [], pulls: [], pages: [], rows: [] };
  const pat = likePattern(q);
  const visible = await visibleProjectIds(db, actor.id, actor.access);
  const visibleIds = visible.map((p) => p.id);
  const projectName = new Map(visible.map((p) => [p.id, p.name]));

  // 任務、Pull request、空間清單互不相依，同時查詢；空間清單沿用已算好的可見專案。
  const [tasks, pulls, spaces] = await Promise.all([
    visibleIds.length
      ? db
          .select({
            id: workItems.id,
            title: workItems.title,
            status: workItems.status,
            isCompleted: workItems.isCompleted,
            projectId: workItems.projectId,
            source: workItems.source,
            number: workItems.githubIssueNumber,
            repoName: repos.displayName,
            repoCategory: repos.category,
            repoRepo: repos.name,
          })
          .from(workItems)
          .leftJoin(repos, eq(repos.id, workItems.repoId))
          .where(
            and(
              inArray(workItems.projectId, visibleIds),
              sql`(${workItems.title} ilike ${pat} escape '\\' or ${workItems.body} ilike ${pat} escape '\\' or ${workItems.title} % ${q})`,
            ),
          )
          .orderBy(
            sql`(${workItems.title} ilike ${pat} escape '\\') desc`,
            sql`similarity(${workItems.title}, ${q}) desc`,
            desc(workItems.updatedAt),
          )
          .limit(limit)
      : [],
    visibleIds.length
      ? db
          .select({
            repoId: pullRequests.repoId,
            number: pullRequests.number,
            title: pullRequests.title,
            state: pullRequests.state,
            url: pullRequests.url,
            projectId: repos.projectId,
            repoName: repos.displayName,
            repoRepo: repos.name,
          })
          .from(pullRequests)
          .innerJoin(repos, eq(repos.id, pullRequests.repoId))
          .where(and(inArray(repos.projectId, visibleIds), sql`(${pullRequests.title} ilike ${pat} escape '\\' or ${pullRequests.title} % ${q})`))
          .orderBy(sql`(${pullRequests.title} ilike ${pat} escape '\\') desc`, sql`similarity(${pullRequests.title}, ${q}) desc`, desc(pullRequests.githubUpdatedAt))
          .limit(limit)
      : [],
    listSpaces(db, actor, visible),
  ]);
  const spaceIds = spaces.map((s) => s.id);
  const spaceName = new Map(spaces.map((s) => [s.id, s.kind === "team" ? null : s.name]));

  // 頁面與資料庫列兩個搜尋互不相依，同時查詢。
  const rowParent = sql.raw('"kb_pages"."parent_id"');
  const [pageRows, rowRows] = await Promise.all([
    spaceIds.length
      ? db
          .select({ id: kbPages.id, title: kbPages.title, kind: kbPages.kind, spaceId: kbPages.spaceId, snippet: sql<string>`left(${kbPages.textContent}, 160)` })
          .from(kbPages)
          .where(
            and(
              inArray(kbPages.spaceId, spaceIds),
              isNull(kbPages.deletedAt),
              inArray(kbPages.kind, ["page", "database"]),
              sql`(${kbPages.title} ilike ${pat} escape '\\' or ${kbPages.textContent} ilike ${pat} escape '\\' or ${kbPages.title} % ${q})`,
            ),
          )
          .orderBy(sql`(${kbPages.title} ilike ${pat} escape '\\') desc`, sql`similarity(${kbPages.title}, ${q}) desc`, desc(kbPages.updatedAt))
          .limit(limit * 3)
      : [],
    // 資料庫列：標題或任一文字型屬性值包含關鍵字（屬性值在 jsonb 裡，沒有索引；每個資料庫上限 5000 列，加 LIMIT）。
    // 子查詢裡的欄位要寫明表名：drizzle 在單表查詢會省略表名，欄位會被內層的別名 db 搶走。
    spaceIds.length
      ? db
          .select({
            id: kbPages.id,
            title: kbPages.title,
            spaceId: kbPages.spaceId,
            databaseId: kbPages.parentId,
            databaseTitle: sql<string>`(select db.title from "kb_pages" as db where db.id = ${rowParent})`,
          })
          .from(kbPages)
          .where(
            and(
              inArray(kbPages.spaceId, spaceIds),
              isNull(kbPages.deletedAt),
              eq(kbPages.kind, "row"),
              sql`exists (select 1 from "kb_pages" as db where db.id = ${rowParent} and db.deleted_at is null)`,
              sql`(${kbPages.title} ilike ${pat} escape '\\' or exists (select 1 from jsonb_each_text(${sql.raw('"kb_pages"."cells"')}) e where e.value ilike ${pat} escape '\\'))`,
            ),
          )
          .orderBy(sql`(${kbPages.title} ilike ${pat} escape '\\') desc`, desc(kbPages.updatedAt))
          .limit(limit * 3)
      : [],
  ]);
  // 單頁權限（KB-44）：私人與被限制的頁面、資料庫列不出現在搜尋；多取一些再過濾，才湊得滿筆數。
  const viewable = await viewableIds(db, actor, [...pageRows.map((p) => p.id), ...rowRows.map((r) => r.id)]);

  return {
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      isCompleted: t.isCompleted,
      projectId: t.projectId,
      projectName: projectName.get(t.projectId) ?? "",
      tab: t.source === "native" ? "general" : t.repoCategory,
      number: t.number,
      repoName: t.repoName ?? t.repoRepo,
    })),
    pulls: pulls.map((p) => ({
      repoId: p.repoId,
      number: p.number,
      title: p.title,
      state: p.state,
      url: p.url,
      projectId: p.projectId,
      projectName: projectName.get(p.projectId) ?? "",
      repoName: p.repoName ?? p.repoRepo,
    })),
    // spaceId 要回傳：AI 工具靠它把結果縮到 token 範圍內的空間（AI-3）。
    pages: pageRows.filter((p) => viewable.has(p.id)).slice(0, limit).map((p) => ({ id: p.id, title: p.title, kind: p.kind, snippet: p.snippet, spaceId: p.spaceId, spaceName: spaceName.get(p.spaceId) ?? null })),
    rows: rowRows.filter((r) => viewable.has(r.id)).slice(0, limit).map((r) => ({ id: r.id, title: r.title, databaseId: r.databaseId, databaseTitle: r.databaseTitle, spaceId: r.spaceId, spaceName: spaceName.get(r.spaceId) ?? null })),
  };
}
