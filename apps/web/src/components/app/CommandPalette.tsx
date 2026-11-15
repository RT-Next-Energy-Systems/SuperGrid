// 指令面板（Ctrl/Cmd+K，design.md 第 7 節）：跳轉專案、知識庫頁面與我的任務。
import { G } from "./glyphs";
import { useEffect, useMemo, useRef, useState } from "react";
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
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<Item[]>([]);
  const [tasks, setTasks] = useState<Item[]>([]);
  const [pages, setPages] = useState<Item[]>([]);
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

  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => {
      void api<{ pages: { id: string; title: string; spaceName: string | null }[] }>("GET", `/kb/search?q=${encodeURIComponent(query)}`).then((r) => {
        if (r.ok)
          setPages(
            r.data.pages.slice(0, 8).map((p) => ({ id: `k${p.id}`, label: p.title || t("kb.untitled"), hint: p.spaceName ?? t("kb.team"), href: `/kb/${p.id}`, icon: G.kb })),
          );
      });
    }, 150);
    return () => clearTimeout(id);
  }, [query, open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filter = (list: Item[]) => (q ? list.filter((i) => `${i.label} ${i.hint ?? ""}`.toLowerCase().includes(q)) : list);
    return [...filter(actions), ...filter(projects).slice(0, 6), ...filter(tasks).slice(0, 6), ...pages];
  }, [actions, projects, tasks, pages, query]);

  function go(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.run) void item.run();
    else if (item.href) navigate(item.href);
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={dialogCancel(onClose)}
      onClick={(e) => closeOnBackdrop(e, onClose)}
      aria-label={t("nav.search")}
      className="data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-top-2 data-[state=closed]:fill-mode-forwards duration-(--sg-dur) mx-auto mt-[12vh] w-[min(560px,calc(100vw-32px))] rounded-lg border border-border bg-card p-0 text-foreground shadow-lg backdrop:bg-black/30"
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
        {items.map((item, i) => (
          <li
            key={item.id}
            id={`palette-${item.id}`}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => go(item)}
            className={`flex h-9 cursor-pointer items-center gap-3 px-4 text-sm ${i === active ? "bg-muted" : ""}`}
          >
            <item.icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
            <span className="truncate">{item.label}</span>
            {item.hint && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{item.hint}</span>}
          </li>
        ))}
      </ul>
    </dialog>
  );
}
