// /kb：知識庫總覽。列出所有頁面，分成團隊知識與專案知識；可搜尋標題、依類型與範圍篩選。
// 沒有篩選時顯示資料夾樹（可收合）；有搜尋或篩選時改成平面清單並顯示所在路徑。
import { Building2, ChevronRight, Database, FileText, Folder, FolderOpen, FolderPlus, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TrashPopover } from "../../components/app/KbTrash";
import { PageBar, PageTitle } from "../../components/app/PageBar";
import { Segmented } from "../../components/app/Segmented";
import { button, input, select } from "../../components/app/styles";
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import type { Me } from "../../lib/auth-client";
import { navigate } from "../../lib/router";
import { notifyTreeChanged, onTreeChanged } from "../../lib/tree-events";
import { type Department, DepartmentDrawer } from "./DepartmentDrawer";

interface Space { id: string; kind: "team" | "project"; projectId: string | null; name: string | null }
interface Node { id: string; title: string; kind: "page" | "folder" | "department" | "database"; icon: string | null; parentId: string | null; position: number; updatedAt: string }
type Kind = "all" | Node["kind"];

const focus = "focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";
const rowAction = `inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground ${focus}`;

function useOverview() {
  const [data, setData] = useState<{ spaces: Space[]; departments: Department[]; pages: Record<string, { canEdit: boolean; pages: Node[] }> } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const load = useCallback(async () => {
    const sp = await api<{ spaces: Space[] }>("GET", "/kb/spaces");
    if (!sp.ok) return setError(sp.error);
    const deps = await api<{ departments: Department[] }>("GET", "/kb/departments");
    const results = await Promise.all(sp.data.spaces.map(async (s) => [s.id, await api<{ canEdit: boolean; pages: Node[] }>("GET", `/kb/spaces/${s.id}/pages`)] as const));
    setData({ spaces: sp.data.spaces, departments: deps.ok ? deps.data.departments : [], pages: Object.fromEntries(results.filter(([, r]) => r.ok).map(([id, r]) => [id, (r as { ok: true; data: { canEdit: boolean; pages: Node[] } }).data])) });
  }, []);
  useEffect(() => {
    void load();
    return onTreeChanged(() => void load());
  }, [load]);
  return { data, error, reload: load };
}

function KindIcon({ node, open }: { node: Pick<Node, "kind" | "icon">; open?: boolean }) {
  if (node.icon) return <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center text-sm leading-none">{node.icon}</span>;
  const Icon = node.kind === "database" ? Database : node.kind === "department" ? Building2 : node.kind === "folder" ? (open ? FolderOpen : Folder) : FileText;
  return <Icon size={16} aria-hidden className="mx-0.5 shrink-0 text-muted-foreground" />;
}

interface SectionCtx {
  canEdit: boolean;
  departments: Map<string, Department>;
  canManageDepartments: boolean;
  onAdd: (parentId: string, kind: "page" | "folder") => void;
  onEditDepartment: (d: Department) => void;
}

function SpaceSection({ title, nodes, flat, query, ctx, emptyText }: { title: string | null; nodes: Node[]; flat: boolean; query: boolean; ctx: SectionCtx; emptyText?: string }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const byParent = useMemo(() => {
    const m = new Map<string | null, Node[]>();
    for (const n of nodes) (m.get(n.parentId) ?? m.set(n.parentId, []).get(n.parentId)!).push(n);
    for (const list of m.values()) list.sort((a, b) => a.position - b.position);
    return m;
  }, [nodes]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const pathOf = (n: Node) => {
    const parts: string[] = [];
    for (let cur = n.parentId ? byId.get(n.parentId) : undefined; cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) parts.unshift(cur.title || t("kb.untitled"));
    return parts.join(" / ");
  };

  const row = (n: Node, depth: number, hasChildren: boolean) => {
    const isFolder = n.kind === "folder" || n.kind === "department";
    const dept = n.kind === "department" ? ctx.departments.get(n.id) : undefined;
    const container = isFolder;
    const open = !closed.has(n.id);
    const label = n.title || t("kb.untitled");
    const body = (
      <>
        <KindIcon node={n} open={isFolder && open} />
        <span className="min-w-0 truncate">{label}</span>
        {flat && pathOf(n) && <span className="hidden min-w-0 truncate text-xs text-muted-foreground sm:inline">{pathOf(n)}</span>}
        {dept && (
          <span className="hidden min-w-0 truncate text-xs text-muted-foreground md:inline">
            {[dept.ownerName && `${t("dept.owner")}：${dept.ownerName}`, dept.relatedIds.length > 0 && `${t("dept.related")}：${dept.relatedIds.map((id) => ctx.departments.get(id)?.name).filter(Boolean).join("、")}`].filter(Boolean).join(" · ")}
          </span>
        )}
      </>
    );
    return (
      <li key={n.id} className="flex h-9 items-center gap-1 rounded-md pr-2 hover:bg-accent" style={{ paddingLeft: flat ? 8 : 8 + depth * 20 }}>
        {!flat && (
          <button
            type="button"
            aria-label={open ? t("nav.collapse") : t("nav.expand")}
            aria-expanded={hasChildren ? open : undefined}
            tabIndex={hasChildren ? 0 : -1}
            aria-hidden={!hasChildren}
            onClick={() => setClosed((c) => { const x = new Set(c); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x; })}
            className={`inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted ${focus} ${hasChildren ? "" : "invisible"}`}
          >
            <ChevronRight size={14} aria-hidden className={`transition-transform duration-120 ease-out ${open ? "rotate-90" : ""}`} />
          </button>
        )}
        {isFolder && !flat ? (
          <button type="button" onClick={() => setClosed((c) => { const x = new Set(c); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x; })} className={`flex min-w-0 flex-1 items-center gap-2 text-left text-sm ${focus} rounded-sm`}>
            {body}
          </button>
        ) : isFolder ? (
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">{body}</span>
        ) : (
          <a href={`/kb/${n.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(`/kb/${n.id}`); }} className={`flex min-w-0 flex-1 items-center gap-2 text-sm ${focus} rounded-sm`}>
            {body}
          </a>
        )}
        {container && ctx.canEdit && (
          <span className="flex shrink-0 items-center">
            <button type="button" aria-label={t("kb.newPage")} title={t("kb.newPage")} onClick={() => ctx.onAdd(n.id, "page")} className={rowAction}>
              <Plus size={16} aria-hidden />
            </button>
            <button type="button" aria-label={t("kb.newFolder")} title={t("kb.newFolder")} onClick={() => ctx.onAdd(n.id, "folder")} className={rowAction}>
              <FolderPlus size={16} aria-hidden />
            </button>
            {dept && ctx.canManageDepartments && (
              <button type="button" aria-label={t("dept.edit")} title={t("dept.edit")} onClick={() => ctx.onEditDepartment(dept)} className={rowAction}>
                <Pencil size={16} aria-hidden />
              </button>
            )}
          </span>
        )}
        <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">{formatRelative(n.updatedAt)}</span>
      </li>
    );
  };

  const walk = (parentId: string | null, depth: number): React.ReactNode[] =>
    (byParent.get(parentId) ?? []).flatMap((n) => {
      const kids = byParent.get(n.id) ?? [];
      const isContainer = n.kind === "folder" || n.kind === "department";
      return [row(n, depth, kids.length > 0 || isContainer), ...(closed.has(n.id) ? [] : isContainer && kids.length === 0 ? [
        <li key={`${n.id}-empty`} style={{ paddingLeft: 8 + (depth + 1) * 20 + 24 }} className="h-8 text-xs leading-8 text-muted-foreground">{t("side.noSubpages")}</li>,
      ] : walk(n.id, depth + 1))];
    });

  return (
    <section className="flex flex-col gap-1">
      {title && <h3 className="px-2 text-xs font-medium text-muted-foreground">{title}</h3>}
      {nodes.length === 0 ? (
        <p className="px-2 py-2 text-sm text-muted-foreground">{query ? t("kb.noMatch") : (emptyText ?? t("side.empty"))}</p>
      ) : (
        <ul>{flat ? [...nodes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n) => row(n, 0, false)) : walk(null, 0)}</ul>
      )}
    </section>
  );
}

export function KbOverview({ me }: { me: Me }) {
  const { data, error, reload } = useOverview();
  const [trashEl, setTrashEl] = useState<HTMLElement | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [scope, setScope] = useState("all");
  const [deptDrawer, setDeptDrawer] = useState<{ department: Department | null } | null>(null);
  const canManageDepartments = me.permissions.includes("kb.departments.manage");

  if (error) return <LoadError error={error} />;
  if (!data) return <Skeleton rows={8} />;

  const team = data.spaces.find((s) => s.kind === "team");
  const projects = data.spaces.filter((s) => s.kind === "project" && (data.pages[s.id]?.pages.length || data.pages[s.id]?.canEdit));
  const q = query.trim().toLowerCase();
  const filtering = q !== "" || kind !== "all";
  const pick = (s: Space) => {
    const all = data.pages[s.id]?.pages ?? [];
    return filtering ? all.filter((n) => (kind === "all" || n.kind === kind) && (q === "" || (n.title || t("kb.untitled")).toLowerCase().includes(q))) : all;
  };
  const showTeam = !!team && (scope === "all" || scope === "team");
  const shownProjects = projects.filter((s) => scope === "all" || scope === "projects" || scope === s.id).filter((s) => !filtering || pick(s).length > 0);

  async function add(spaceId: string, parentId: string, k: "page" | "folder") {
    const res = await api<{ id: string }>("POST", `/kb/spaces/${spaceId}/pages`, { title: "", kind: k, parentId });
    if (!res.ok) return;
    notifyTreeChanged();
    if (k === "page") navigate(`/kb/${res.data.id}`);
  }
  const departments = new Map(data.departments.map((d) => [d.id, d]));
  const ctxFor = (s: Space): SectionCtx => ({
    canEdit: data.pages[s.id]?.canEdit ?? false,
    departments,
    canManageDepartments,
    onAdd: (parentId, k) => void add(s.id, parentId, k),
    onEditDepartment: (d) => setDeptDrawer({ department: d }),
  });

  const teamNodes = team ? pick(team) : [];
  const nothing = filtering && (!showTeam || teamNodes.length === 0) && shownProjects.length === 0;

  const editableSpaces = data.spaces.filter((s) => data.pages[s.id]?.canEdit);

  return (
    <div className="flex flex-col gap-4">
      <PageBar>
        <PageTitle>{t("nav.kb")}</PageTitle>
        <div className="relative min-w-[160px] max-w-xs flex-1">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("kb.searchPages")} aria-label={t("kb.searchPages")} className={`${input} !h-8 pl-8`} />
        </div>
        <Segmented
          label={t("kb.filterType")}
          value={kind}
          onChange={setKind}
          options={[
            { value: "all", label: t("kb.all") },
            { value: "page", label: t("kb.typePage") },
            { value: "folder", label: t("kb.typeFolder") },
            { value: "database", label: t("kb.typeDatabase") },
          ]}
        />
        <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label={t("kb.filterScope")} className={`${select} !h-8`}>
          <option value="all">{t("kb.allScopes")}</option>
          <option value="team">{t("kb.teamKnowledge")}</option>
          <option value="projects">{t("kb.projectKnowledge")}</option>
          {projects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name ?? ""}
            </option>
          ))}
        </select>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" ref={setTrashEl} aria-haspopup="dialog" className={button.sm.ghost} onClick={() => setShowTrash((v) => !v)}>
            <Trash2 size={16} aria-hidden />
            {t("side.trash")}
          </button>
          {canManageDepartments && (
            <button type="button" className={button.sm.primary} onClick={() => setDeptDrawer({ department: null })}>
              <Plus size={16} aria-hidden />
              {t("dept.new")}
            </button>
          )}
        </div>
      </PageBar>
      <DepartmentDrawer open={deptDrawer !== null} department={deptDrawer?.department ?? null} departments={data.departments} onClose={() => setDeptDrawer(null)} onSaved={() => { notifyTreeChanged(); void reload(); }} />
      {showTrash && <TrashPopover anchor={trashEl} spaces={editableSpaces} onClose={() => setShowTrash(false)} onChanged={() => void reload()} />}

      {nothing && <p className="px-2 py-6 text-sm text-muted-foreground">{t("kb.noMatch")}</p>}

      {showTeam && team && !(filtering && teamNodes.length === 0) && (
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-medium">{t("kb.teamKnowledge")}</h2>
          <SpaceSection title={null} nodes={teamNodes} flat={filtering} query={filtering} ctx={ctxFor(team)} emptyText={t("dept.empty")} />
        </div>
      )}

      {shownProjects.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">{t("kb.projectKnowledge")}</h2>
          {shownProjects.map((s) => (
            <SpaceSection key={s.id} title={s.name ?? ""} nodes={pick(s)} flat={filtering} query={filtering} ctx={ctxFor(s)} />
          ))}
        </div>
      )}
    </div>
  );
}
