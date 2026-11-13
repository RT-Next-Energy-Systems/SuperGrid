// 指令面板（Ctrl/Cmd+K，design.md 第 7 節）：跳轉專案、知識庫頁面與我的任務。
import { BookOpen, FileText, FilePlus, FolderKanban, ListTodo } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { navigate } from "../../lib/router";

interface Item {
  id: string;
  label: string;
  hint?: string;
  href?: string;
  /** 動作項目：執行而不是跳轉。 */
  run?: () => Promise<void>;
  icon: typeof FileText;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<Item[]>([]);
  const [tasks, setTasks] = useState<Item[]>([]);
  const [pages, setPages] = useState<Item[]>([]);
  const [active, setActive] = useState(0);
  const [teamSpace, setTeamSpace] = useState<string | null>(null);
  // 常用動作（design.md 第 7 節）：新增知識庫頁面。
  const actions = useMemo<Item[]>(
    () =>
      teamSpace
        ? [
            {
              id: "a-new-page",
              label: t("nav.newPage"),
              icon: FilePlus,
              run: async () => {
                const res = await api<{ id: string }>("POST", `/kb/spaces/${teamSpace}/pages`, { title: "" });
                if (res.ok) navigate(`/kb/${res.data.id}`);
              },
            },
          ]
        : [],
    [teamSpace],
  );

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setQuery("");
      setActive(0);
      void api<{ spaces: { id: string; kind: string }[] }>("GET", "/kb/spaces").then((r) => {
        if (r.ok) setTeamSpace(r.data.spaces.find((s) => s.kind === "team")?.id ?? null);
      });
      void api<{ projects: { id: string; name: string }[] }>("GET", "/projects").then((r) => {
        if (r.ok) setProjects(r.data.projects.map((p) => ({ id: `p${p.id}`, label: p.name, href: `/projects/${p.id}`, icon: FolderKanban })));
      });
      void api<{ myTasks: { id: string; title: string; projectId: string; projectName: string; tab: string }[] }>("GET", "/overview").then((r) => {
        if (r.ok)
          setTasks(
            r.data.myTasks.map((w) => ({ id: `t${w.id}`, label: w.title, hint: w.projectName, href: `/projects/${w.projectId}/${w.tab}?item=${w.id}`, icon: ListTodo })),
          );
      });
    }
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => {
      void api<{ pages: { id: string; title: string; spaceName: string | null }[] }>("GET", `/kb/search?q=${encodeURIComponent(query)}`).then((r) => {
        if (r.ok)
          setPages(
            r.data.pages.slice(0, 8).map((p) => ({ id: `k${p.id}`, label: p.title || t("kb.untitled"), hint: p.spaceName ?? t("kb.team"), href: `/kb/${p.id}`, icon: BookOpen })),
          );
      });
    }, 150);
    return () => clearTimeout(id);
  }, [query, open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filter = (list: Item[]) => (q ? list.filter((i) => i.label.toLowerCase().includes(q)) : list);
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
      aria-label={t("nav.search")}
      className="mx-auto mt-[12vh] w-[min(560px,calc(100vw-32px))] rounded-lg border border-border bg-card p-0 text-foreground shadow-lg backdrop:bg-black/30"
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
