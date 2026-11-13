// DatabaseView 與 RowPanel 共用的操作（KB-14）：新增選項、搜尋關聯目標的列。
import { api } from "../../../lib/api";
import type { DbContextValue } from "./context";
import { OPTION_COLORS, type DbMeta, type Option, type Property } from "./types";

export function makeOps(meta: DbMeta, reloadMeta: () => void, report: DbContextValue["reportError"]) {
  async function createOption(prop: Property, name: string): Promise<Option | null> {
    const existing = Array.isArray(prop.config.options) ? (prop.config.options as Option[]) : [];
    const option: Option = {
      id: crypto.randomUUID(),
      name,
      color: OPTION_COLORS[(existing.length % (OPTION_COLORS.length - 1)) + 1]!,
      ...(prop.type === "status" ? { group: "todo" as const } : {}),
    };
    const res = await api("PATCH", `/kb/databases/${meta.id}/properties/${prop.id}`, { config: { options: [...existing, option] } });
    if (!res.ok) {
      report(res.error);
      return null;
    }
    reloadMeta();
    return option;
  }

  async function searchRows(databaseId: string, query: string) {
    const res = await api<{ rows: { id: string; cells: Record<string, unknown> }[] }>("POST", `/kb/databases/${databaseId}/query`, { search: query });
    if (!res.ok) return [];
    const meta = await api<DbMeta>("GET", `/kb/databases/${databaseId}`);
    const title = meta.ok ? meta.data.properties.find((p) => p.type === "title")?.id : undefined;
    return res.data.rows.slice(0, 50).map((r) => ({ id: r.id, title: String((title && r.cells[title]) ?? "") }));
  }

  return { createOption, searchRows };
}
