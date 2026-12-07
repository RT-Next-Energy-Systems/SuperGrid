// 指令面板（Ctrl/Cmd+K，ADR 0055）：RTnexen UI Kit 的 CommandPalette（原生 dialog）。
// 跳轉專案、知識庫頁面與我的任務。搜尋由後端過濾（OVR-5），所以 kit 的內建過濾關掉（filter 恆為 true）；
// 手機與觸控的全高底部面板、避開螢幕鍵盤都由 kit 處理。
import { G } from "./glyphs";
import { useEffect, useMemo, useState } from "react";
import { CommandPalette as KitCommandPalette, type CommandItem } from "@kit/UI";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";
import { notifyTreeChanged } from "../../lib/tree-events";

interface Item {
  id: string;
  label: string;
  hint?: string;
  href?: string;
  /** 動作項目：執行而不是跳轉。 */
  run?: () => Promise<void>;
  icon: typeof G.page;
  /** 分組；換組時顯示一次標題。 */
  group?: "actions" | "projects" | "tasks" | "pulls" | "pages" | "rows";
}

interface SearchResult {
  tasks: { id: string; title: string; isCompleted: boolean; projectId: string; projectName: string; tab: string; number: number | null; repoName: string | null }[];
  pulls: { repoId: string; number: number; title: string; state: string; projectId: string; projectName: string; repoName: string | null }[];
  pages: { id: string; title: string; kind: string; spaceName: string | null }[];
  rows: { id: string; title: string; databaseTitle: string | null; spaceName: string | null }[];
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<Item[]>([]);
  const [tasks, setTasks] = useState<Item[]>([]);
  const [pages, setPages] = useState<Item[]>([]);
  const [found, setFound] = useState<SearchResult | null>(null);
  const [teamSpace, setTeamSpace] = useState<string | null>(null);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  // 常用動作（design.md 第 7 節）：新增知識庫頁面。團隊空間最上層只能放部門（KB-35），
  // 所以每個部門各一個「新增頁面」，頁面一定歸屬在明確的部門底下，不產生孤兒頁。
  const actions = useMemo<Item[]>(
    () => [
      { id: "a-calendar", label: t("nav.calendar"), href: "/calendar", icon: G.calendarPage },
      ...(teamSpace
        ? departments.map((d) => ({
            id: `a-new-page-${d.id}`,
            label: t("nav.newPage"),
            hint: d.name,
            icon: G.add,
            run: async () => {
              const res = await api<{ id: string }>("POST", `/kb/spaces/${teamSpace}/pages`, { title: "", parentId: d.id });
              if (res.ok) {
                notifyTreeChanged();
                navigate(`/kb/${res.data.id}`);
              }
            },
          }))
        : []),
    ],
    [teamSpace, departments],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      void api<{ spaces: { id: string; kind: string }[] }>("GET", "/kb/spaces").then((r) => {
        if (r.ok) setTeamSpace(r.data.spaces.find((s) => s.kind === "team")?.id ?? null);
      });
      void api<{ departments: { id: string; name: string }[] }>("GET", "/kb/departments").then((r) => {
        if (r.ok) setDepartments(r.data.departments);
      });
      void api<{ projects: { id: string; name: string }[] }>("GET", "/projects").then((r) => {
        if (r.ok) setProjects(r.data.projects.map((p) => ({ id: `p${p.id}`, label: p.name, href: `/projects/${p.id}`, icon: G.project })));
      });
      void api<{ myTasks: { id: string; title: string; projectId: string; projectName: string; tab: string }[] }>("GET", "/overview").then((r) => {
        if (r.ok)
          setTasks(
            r.data.myTasks.map((w) => ({ id: `t${w.id}`, label: w.title, hint: w.projectName, href: `/projects/${w.projectId}?tab=${w.tab}&item=${w.id}`, icon: G.task })),
          );
      });
    }
  }, [open]);

  // 沒有關鍵字時列出最近的頁面；有關鍵字時改用全站搜尋（OVR-5）：任務、PR、頁面、資料庫列，權限由後端先過濾。
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    let stale = false;
    const id = setTimeout(() => {
      if (!q) {
        setFound(null);
        void api<{ pages: { id: string; title: string; spaceName: string | null }[] }>("GET", "/kb/search?q=").then((r) => {
          if (r.ok && !stale)
            setPages(r.data.pages.slice(0, 8).map((p) => ({ id: `k${p.id}`, label: p.title || t("kb.untitled"), hint: p.spaceName ?? t("kb.team"), href: `/kb/${p.id}`, icon: G.kb, group: "pages" as const })));
        });
        return;
      }
      void api<SearchResult>("GET", `/search?q=${encodeURIComponent(q)}`).then((r) => {
        if (r.ok && !stale) setFound(r.data);
      });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(id);
    };
  }, [query, open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filter = (list: Item[]) => (q ? list.filter((i) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(q)) : list);
    const withGroup = (list: Item[], group: Item["group"]) => list.map((i) => ({ ...i, group }));
    if (q && found) {
      const name = (s: string | null) => s ?? "";
      return [
        ...withGroup(filter(actions), "actions"),
        ...withGroup(filter(projects).slice(0, 4), "projects"),
        ...found.tasks.map<Item>((w) => ({
          id: `t${w.id}`,
          label: w.title,
          hint: `${w.projectName}${w.number ? ` · ${name(w.repoName)}#${w.number}` : ""}${w.isCompleted ? ` · ${t("palette.done")}` : ""}`,
          href: `/projects/${w.projectId}?tab=${w.tab}&item=${w.id}`,
          icon: G.task,
          group: "tasks",
        })),
        ...found.pulls.map<Item>((p) => ({
          id: `r${p.repoId}-${p.number}`,
          label: p.title,
          hint: `${name(p.repoName)}#${p.number} · ${t(`palette.pr.${p.state}` as "palette.pr.open")}`,
          href: `/projects/${p.projectId}?tab=code`,
          icon: G.pullRequest,
          group: "pulls",
        })),
        ...found.pages.map<Item>((p) => ({ id: `k${p.id}`, label: p.title || t("kb.untitled"), hint: p.spaceName ?? t("kb.team"), href: `/kb/${p.id}`, icon: p.kind === "database" ? G.database : G.kb, group: "pages" })),
        ...found.rows.map<Item>((r) => ({ id: `w${r.id}`, label: r.title || t("kb.untitled"), hint: r.databaseTitle || t("kb.untitled"), href: `/kb/${r.id}`, icon: G.database, group: "rows" })),
      ];
    }
    return [...withGroup(filter(actions), "actions"), ...withGroup(filter(projects).slice(0, 6), "projects"), ...withGroup(filter(tasks).slice(0, 6), "tasks"), ...pages];
  }, [actions, projects, tasks, pages, found, query]);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const commandItems = useMemo<CommandItem[]>(
    () =>
      items.map((i) => ({
        id: i.id,
        label: i.label,
        subtitle: i.hint,
        group: i.group ? t(`palette.group.${i.group}` as "palette.group.tasks") : undefined,
        icon: <i.icon size={16} strokeWidth={1.5} aria-hidden />,
      })),
    [items],
  );

  function go(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.run) void item.run();
    else if (item.href) navigate(item.href);
  }

  return (
    <KitCommandPalette
      open={open}
      onOpenChange={(next) => !next && onClose()}
      items={commandItems}
      onSelect={(c) => go(byId.get(c.id))}
      filter={() => true}
      enableShortcut={false}
      placeholder={t("nav.searchPlaceholder")}
      emptyText={query.trim() && found ? t("palette.noResults") : ""}
      closeLabel={t("task.close")}
      aria-label={t("nav.search")}
      // kit 沒有 onQueryChange：輸入框的 input 事件會冒泡到 dialog，從這裡取得關鍵字去後端搜尋。
      onInput={(e) => {
        if (e.target instanceof HTMLInputElement) setQuery(e.target.value);
      }}
    />
  );
}
