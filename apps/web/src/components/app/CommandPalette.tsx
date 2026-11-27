// 指令面板（Ctrl/Cmd+K，design.md 第 7 節、ADR 0045）：shadcn/ui 的 Command（cmdk）放在 Dialog（Radix）裡，
// 跳轉專案、知識庫頁面與我的任務。搜尋由後端過濾（OVR-5），所以 cmdk 的內建過濾關掉。
import { G } from "./glyphs";
import { useEffect, useMemo, useState } from "react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { useDevice } from "../../lib/device";
import { navigate } from "../../lib/router";
import { notifyTreeChanged } from "../../lib/tree-events";
import { keyboardInset, onVisibleAreaChange } from "../../lib/viewport";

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
  const { isPhone, isTablet, touch } = useDevice();
  const [inset, setInset] = useState(0);
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<Item[]>([]);
  const [tasks, setTasks] = useState<Item[]>([]);
  const [pages, setPages] = useState<Item[]>([]);
  const [found, setFound] = useState<SearchResult | null>(null);
  const [teamSpace, setTeamSpace] = useState<string | null>(null);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!open) return;
    const sync = () => setInset(keyboardInset());
    sync();
    return onVisibleAreaChange(sync);
  }, [open]);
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

  function go(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.run) void item.run();
    else if (item.href) navigate(item.href);
  }

  // 連續同組的項目放進同一個 CommandGroup（換組時顯示一次標題）。
  const groups = items.reduce<{ group: Item["group"]; items: Item[] }[]>((acc, item) => {
    const last = acc[acc.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else acc.push({ group: item.group, items: [item] });
    return acc;
  }, []);

  // 三模式位置與鍵盤避讓（display-modes.md D5）：手機靠上貼齊安全區並留出軟鍵盤空間，平板與電腦避開 WCO 標題列；觸控模式附關閉鈕。
  const dialogCls = isPhone
    ? "top-[max(12px,env(safe-area-inset-top))] w-[calc(100vw-24px)] translate-y-0 gap-0 sm:max-w-none"
    : isTablet
      ? "top-[max(8dvh,calc(var(--titlebar-h)+16px))] w-[min(600px,calc(100vw-48px))] translate-y-0 gap-0 sm:max-w-none"
      : "top-[max(12dvh,calc(var(--titlebar-h)+24px))] w-[min(580px,calc(100vw-32px))] translate-y-0 gap-0 sm:max-w-none";

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t("nav.search")}
      description={t("nav.searchPlaceholder")}
      showCloseButton={touch}
      shouldFilter={false}
      className={dialogCls}
    >
      <CommandInput value={query} onValueChange={setQuery} placeholder={t("nav.searchPlaceholder")} aria-label={t("nav.search")} className={touch ? "pr-10" : undefined} />
      <CommandList
        style={inset > 0 ? { maxHeight: `max(120px, calc(100dvh - ${inset}px - 116px))` } : undefined}
        className={isPhone ? "max-h-[55dvh]" : "max-h-[50dvh]"}
      >
        {query.trim() && found && items.length === 0 && <CommandEmpty>{t("palette.noResults")}</CommandEmpty>}
        {groups.map((g, gi) => {
          const entries = g.items.map((item) => (
            <CommandItem key={item.id} value={item.id} onSelect={() => go(item)} className="h-9 gap-3 px-2 pointer-coarse:h-11">
              <item.icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
              <span className="truncate">{item.label}</span>
              {item.hint && <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{item.hint}</span>}
            </CommandItem>
          ));
          return g.group ? (
            <CommandGroup key={`${g.group}-${gi}`} heading={t(`palette.group.${g.group}` as "palette.group.tasks")}>
              {entries}
            </CommandGroup>
          ) : (
            <CommandGroup key={`none-${gi}`}>{entries}</CommandGroup>
          );
        })}
      </CommandList>
    </CommandDialog>
  );
}
