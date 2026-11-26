// 指令面板（Ctrl/Cmd+K，design.md 第 7 節）：跳轉專案、知識庫頁面與我的任務。
import { G } from "./glyphs";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "./StateView";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { dialogCancel, useDialogPresence } from "../../lib/presence";
import { closeOnBackdrop } from "../../lib/dismiss";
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
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<Item[]>([]);
  const [tasks, setTasks] = useState<Item[]>([]);
  const [pages, setPages] = useState<Item[]>([]);
  const [found, setFound] = useState<SearchResult | null>(null);
  const [active, setActive] = useState(0);
  const [teamSpace, setTeamSpace] = useState<string | null>(null);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  // 常用動作（design.md 第 7 節）：新增知識庫頁面。團隊空間最上層只能放部門（KB-35），
  // 所以每個部門各一個「新增頁面」，頁面一定歸屬在明確的部門底下，不產生孤兒頁。
  const actions = useMemo<Item[]>(
    () =>
      teamSpace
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
        : [],
    [teamSpace, departments],
  );

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      setQuery("");
      setActive(0);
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
  useDialogPresence(ref, open);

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

  function go(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.run) void item.run();
    else if (item.href) navigate(item.href);
  }

  return (
    <dialog
      ref={ref}
      data-motion="modal"
      onClose={onClose}
      onCancel={dialogCancel(onClose)}
      onClick={(e) => closeOnBackdrop(e, onClose)}
      aria-label={t("nav.search")}
      className=" mx-auto mt-[12vh] w-[min(560px,calc(100vw-32px))] rounded-lg border border-border bg-card p-0 text-foreground shadow-lg backdrop:bg-black/30"
    >
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            go(items[active]);
          }
        }}
        placeholder={t("nav.searchPlaceholder")}
        aria-label={t("nav.search")}
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        aria-activedescendant={items[active] ? `palette-${items[active]!.id}` : undefined}
        className="h-12 w-full border-b border-border bg-transparent px-4 text-sm outline-none"
      />
      <ul id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
        {items.length === 0 && query.trim() && found && (
          <li role="presentation" className="px-4 py-2">
            <EmptyState compact>{t("palette.noResults")}</EmptyState>
          </li>
        )}
        {items.map((item, i) => (
          <Fragment key={item.id}>
            {item.group && item.group !== items[i - 1]?.group && (
              <li role="presentation" className="px-4 pb-1 pt-2 text-xs text-muted-foreground">
                {t(`palette.group.${item.group}` as "palette.group.tasks")}
              </li>
            )}
            <li
              id={`palette-${item.id}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(item)}
              className={`flex h-9 cursor-pointer items-center gap-3 px-4 text-sm pointer-coarse:h-11 ${i === active ? "bg-muted" : ""}`}
            >
              <item.icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
              <span className="truncate">{item.label}</span>
              {item.hint && <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{item.hint}</span>}
            </li>
          </Fragment>
        ))}
      </ul>
    </dialog>
  );
}
