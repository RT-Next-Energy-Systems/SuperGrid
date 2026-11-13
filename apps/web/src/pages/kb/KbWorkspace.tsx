// 知識庫的編輯頁範本（design.md 第 6 節）：頁面樹 + 編輯區。用於 /kb 與專案的知識庫分頁。
import { ChevronDown, ChevronRight, Database, FileText, History, Plus, Star, Trash2 } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { EmojiPicker } from "../../components/app/EmojiPicker";
import { notifyTreeChanged } from "../../lib/tree-events";
import { button, select } from "../../components/app/styles";
import { Drawer, ErrorText, Link, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { formatRelative } from "../../lib/format";
import { navigate } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { KbEditor } from "./Editor";

// 資料庫的介面較大，只在開啟資料庫或列時才載入。
const DatabaseView = lazy(() => import("./database/DatabaseView").then((m) => ({ default: m.DatabaseView })));
const RowProperties = lazy(() => import("./database/RowPanel").then((m) => ({ default: m.RowProperties })));

interface PageNode {
  id: string;
  title: string;
  kind: "page" | "database";
  icon: string | null;
  parentId: string | null;
  position: number;
}

interface PageDetail {
  id: string;
  title: string;
  spaceId: string;
  projectId: string | null;
  parentId: string | null;
  kind: "page" | "database" | "row";
  icon: string | null;
  databaseId: string | null;
  canEdit: boolean;
  favorite: boolean;
  updatedAt: string;
  backlinks: { id: string; title: string | null; forbidden: boolean }[];
}

export interface SpaceRef {
  id: string;
  label: string;
}

function Tree({
  pages,
  parentId,
  selectedId,
  hrefFor,
  onAddChild,
  depth = 0,
}: {
  pages: PageNode[];
  parentId: string | null;
  selectedId: string | null;
  hrefFor: (id: string) => string;
  /** 有編輯權限時，游標移到列上會出現「在這頁底下新增頁面」。 */
  onAddChild?: (id: string) => void;
  depth?: number;
}) {
  const children = pages.filter((p) => p.parentId === parentId);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  if (children.length === 0) return null;
  return (
    <ul role={depth === 0 ? "tree" : "group"} className="flex flex-col">
      {children.map((p) => {
        const hasChildren = pages.some((c) => c.parentId === p.id);
        const open = !collapsed.has(p.id);
        return (
          <li key={p.id} role="treeitem" aria-expanded={hasChildren ? open : undefined} aria-selected={selectedId === p.id}>
            <div className={`group flex h-8 items-center rounded-md ${selectedId === p.id ? "bg-muted font-medium" : "hover:bg-muted"}`} style={{ paddingLeft: depth * 12 }}>
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={open ? t("nav.collapse") : t("nav.expand")}
                  className="inline-flex size-6 items-center justify-center text-muted-foreground"
                  onClick={() =>
                    setCollapsed((s) => {
                      const n = new Set(s);
                      if (n.has(p.id)) n.delete(p.id);
                      else n.add(p.id);
                      return n;
                    })
                  }
                >
                  {open ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden />}
                </button>
              ) : (
                <span className="inline-flex size-6 items-center justify-center text-muted-foreground">
                  {p.kind === "database" ? <Database size={16} strokeWidth={1.5} aria-hidden /> : <FileText size={16} strokeWidth={1.5} aria-hidden />}
                </span>
              )}
              <Link href={hrefFor(p.id)} className="min-w-0 flex-1 truncate pr-2 text-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                {p.title || t("kb.untitled")}
              </Link>
              {onAddChild && p.kind === "page" && (
                <button
                  type="button"
                  aria-label={t("kb.newSubpageIn", { title: p.title || t("kb.untitled") })}
                  title={t("kb.newSubpage")}
                  onClick={() => onAddChild(p.id)}
                  className="mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity duration-120 ease-out hover:bg-accent focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none group-hover:opacity-100 pointer-coarse:opacity-100"
                >
                  <Plus size={16} aria-hidden />
                </button>
              )}
            </div>
            {hasChildren && open && <Tree pages={pages} parentId={p.id} selectedId={selectedId} hrefFor={hrefFor} onAddChild={onAddChild} depth={depth + 1} />}
          </li>
        );
      })}
    </ul>
  );
}

export function SpaceTree({
  space,
  selectedId,
  hrefFor,
  refreshKey,
  autoOpen = false,
}: {
  space: SpaceRef;
  selectedId: string | null;
  hrefFor: (id: string) => string;
  refreshKey: number;
  /** 沒有選取頁面時，自動開啟第一個頁面（避免右側一片空白）。 */
  autoOpen?: boolean;
}) {
  const { state, reload } = useApi<{ canEdit: boolean; pages: PageNode[] }>(`/kb/spaces/${space.id}/pages`);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    if (refreshKey > 0) void reload();
  }, [refreshKey, reload]);
  useEffect(() => {
    if (!autoOpen || selectedId || state.status !== "ready") return;
    const first = state.data.pages.find((p) => p.parentId === null);
    if (first) navigate(hrefFor(first.id), { replace: true });
  }, [autoOpen, selectedId, state, hrefFor]);

  async function createDatabase() {
    const res = await api<{ id: string }>("POST", `/kb/spaces/${space.id}/databases`, { title: "" });
    if (!res.ok) return setError(res.error);
    await reload();
    navigate(hrefFor(res.data.id));
  }

  async function createPage(parentId?: string) {
    const res = await api<{ id: string }>("POST", `/kb/spaces/${space.id}/pages`, { title: "", ...(parentId ? { parentId } : {}) });
    if (!res.ok) return setError(res.error);
    await reload();
    navigate(hrefFor(res.data.id));
  }

  return (
    <section className="flex flex-col gap-1">
      <div className="flex h-8 items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">{space.label}</h2>
        {state.status === "ready" && state.data.canEdit && (
          <button
            type="button"
            aria-label={t("db.newDatabase")}
            title={t("db.newDatabase")}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            onClick={() => void createDatabase()}
          >
            <Database size={16} strokeWidth={1.5} aria-hidden />
          </button>
        )}
        {state.status === "ready" && state.data.canEdit && (
          <button
            type="button"
            aria-label={t("kb.newPage")}
            title={t("kb.newPage")}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            onClick={() => void createPage()}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
      <ErrorText error={error} />
      {state.status === "loading" && <Skeleton rows={3} height="h-7" />}
      {state.status === "ready" && <Tree pages={state.data.pages} parentId={null} selectedId={selectedId} hrefFor={hrefFor} onAddChild={state.data.canEdit ? (id) => void createPage(id) : undefined} />}
      {state.status === "ready" && state.data.canEdit && state.data.pages.length === 0 && (
        <button type="button" className={button.secondary} onClick={() => void createPage()}>
          <Plus size={16} aria-hidden />
          {t("kb.newPage")}
        </button>
      )}
    </section>
  );
}

function Versions({ pageId, canEdit, onRestored }: { pageId: string; canEdit: boolean; onRestored: () => void }) {
  const { state } = useApi<{ versions: { id: string; title: string; createdAt: string; createdBy: string | null }[] }>(`/kb/pages/${pageId}/versions`);
  const [confirm, setConfirm] = useState<{ id: string; createdAt: string } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  if (state.status === "loading") return <Skeleton rows={4} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  return (
    <div className="flex flex-col gap-2">
      <ErrorText error={error} />
      <ul className="flex flex-col">
        {state.data.versions.map((v) => (
          <li key={v.id} className="flex min-h-12 items-center gap-2 border-b border-border py-1 last:border-b-0">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">{v.title || t("kb.untitled")}</span>
              <span className="text-xs text-muted-foreground">
                {formatRelative(v.createdAt)} {v.createdBy}
              </span>
            </div>
            {canEdit && (
              <button type="button" className={button.secondary} onClick={() => setConfirm(v)}>
                {t("kb.restore")}
              </button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={Boolean(confirm)}
        message={t("kb.restoreConfirm", { time: confirm ? formatRelative(confirm.createdAt) : "" })}
        confirmLabel={t("kb.restore")}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const target = confirm!;
          setConfirm(null);
          const res = await api("POST", `/kb/pages/${pageId}/versions/${target.id}/restore`);
          if (!res.ok) return setError(res.error);
          onRestored();
        }}
      />
    </div>
  );
}

export function PageView({
  pageId,
  me,
  hrefFor,
  spaces,
  onTreeChanged,
}: {
  pageId: string;
  me: Me;
  hrefFor: (id: string) => string;
  spaces: SpaceRef[];
  onTreeChanged: () => void;
}) {
  const { state, reload } = useApi<PageDetail>(`/kb/pages/${pageId}`);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const page = state.status === "ready" ? state.data : null;
  const changed = () => {
    changed();
    notifyTreeChanged();
  };
  const { state: tree } = useApi<{ pages: PageNode[] }>(page ? `/kb/spaces/${page.spaceId}/pages` : null);

  useEffect(() => {
    if (page) setTitle(page.title);
  }, [page?.id, page?.title]);

  // 不能移到自己或自己的子頁面底下。
  const moveTargets = useMemo(() => {
    if (!page || tree.status !== "ready") return [];
    const blocked = new Set([page.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of tree.data.pages) {
        if (p.parentId && blocked.has(p.parentId) && !blocked.has(p.id)) {
          blocked.add(p.id);
          changed = true;
        }
      }
    }
    return tree.data.pages.filter((p) => !blocked.has(p.id));
  }, [page, tree]);

  if (state.status === "loading") return <Skeleton rows={8} />;
  if (state.status === "error") return <LoadError error={state.error} httpStatus={state.httpStatus} />;
  const p = state.data;

  async function saveTitle() {
    if (title === p.title) return;
    const res = await api("PATCH", `/kb/pages/${p.id}`, { title });
    if (!res.ok) return setError(res.error);
    await reload();
    changed();
  }

  return (
    <article className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <EmojiPicker
          icon={p.icon}
          canEdit={p.canEdit}
          onPick={async (icon) => {
            const res = await api("PATCH", `/kb/pages/${p.id}`, { icon });
            if (!res.ok) return setError(res.error);
            await reload();
            changed();
          }}
        />
        <input
          aria-label={t("kb.titlePlaceholder")}
          placeholder={t("kb.titlePlaceholder")}
          value={title}
          readOnly={!p.canEdit}
          autoFocus={p.canEdit && !p.title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void saveTitle()}
          onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          className="min-w-0 max-w-[760px] flex-1 bg-transparent text-3xl font-semibold outline-none placeholder:text-muted-foreground"
          maxLength={200}
        />
        <button
          type="button"
          className={button.ghost}
          aria-pressed={p.favorite}
          aria-label={p.favorite ? t("side.unfavorite") : t("side.addFavorite")}
          title={p.favorite ? t("side.unfavorite") : t("side.addFavorite")}
          onClick={async () => {
            await api(p.favorite ? "DELETE" : "POST", `/kb/pages/${p.id}/favorite`);
            await reload();
            notifyTreeChanged();
          }}
        >
          <Star size={16} strokeWidth={1.5} aria-hidden className={p.favorite ? "fill-current" : ""} />
        </button>
        {p.kind !== "database" && (
          <button type="button" className={button.ghost} onClick={() => setVersionsOpen(true)}>
            <History size={16} strokeWidth={1.5} aria-hidden />
            <span className="ml-1">{t("kb.versions")}</span>
          </button>
        )}
        {p.canEdit && (
          <>
            {p.kind !== "row" && <select
              aria-label={t("kb.moveTo")}
              className={select}
              value={p.parentId ?? ""}
              onChange={async (e) => {
                const res = await api("PATCH", `/kb/pages/${p.id}`, { parentId: e.target.value || null });
                if (!res.ok) return setError(res.error);
                await reload();
                changed();
              }}
            >
              <option value="">
                {t("kb.moveTo")}：{t("kb.moveRoot")}
              </option>
              {moveTargets.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {t("kb.moveTo")}：{tp.title || t("kb.untitled")}
                </option>
              ))}
            </select>}
            {p.kind === "page" && <button
              type="button"
              className={button.ghost}
              aria-label={t("kb.newSubpage")}
              title={t("kb.newSubpage")}
              onClick={async () => {
                const res = await api<{ id: string }>("POST", `/kb/spaces/${p.spaceId}/pages`, { title: "", parentId: p.id });
                if (!res.ok) return setError(res.error);
                changed();
                navigate(hrefFor(res.data.id));
              }}
            >
              <Plus size={16} strokeWidth={1.5} aria-hidden />
            </button>}
            <button type="button" className={button.ghost} aria-label={t("kb.delete")} title={t("kb.delete")} onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </>
        )}
      </div>
      <ErrorText error={error} />
      {p.kind === "row" && p.databaseId && (
        <>
          <Link href={hrefFor(p.databaseId)} className="self-start text-xs text-muted-foreground hover:text-foreground hover:underline">
            {t("db.backToDatabase")}
          </Link>
          <Suspense fallback={<Skeleton rows={3} height="h-8" />}>
            <RowProperties databaseId={p.databaseId} rowId={p.id} />
          </Suspense>
        </>
      )}
      {p.kind === "database" ? (
        <Suspense fallback={<Skeleton rows={6} height="h-8" />}>
          <DatabaseView databaseId={p.id} me={me} hrefFor={hrefFor} onTreeChanged={changed} />
        </Suspense>
      ) : (
        <KbEditor key={`${p.id}:${editorKey}`} pageId={p.id} user={{ id: me.id, name: me.name }} canEdit={p.canEdit} spaceId={p.spaceId} canCreatePage={p.kind === "page"} />
      )}
      {p.backlinks.length > 0 && (
        <section className="mt-8 flex max-w-[760px] flex-col gap-1 border-t border-border pt-4">
          <h2 className="text-xs font-medium text-muted-foreground">{t("kb.backlinks")}</h2>
          <ul className="flex flex-col">
            {p.backlinks.map((b) => (
              <li key={b.id} className="flex h-8 items-center">
                {b.forbidden ? (
                  <span className="text-sm text-muted-foreground">{t("kb.noPermission")}</span>
                ) : (
                  <Link href={hrefFor(b.id)} className="text-sm text-foreground hover:underline">
                    {b.title || t("kb.untitled")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Drawer open={versionsOpen} title={t("kb.versions")} onClose={() => setVersionsOpen(false)}>
        <Versions
          pageId={p.id}
          canEdit={p.canEdit}
          onRestored={() => {
            setVersionsOpen(false);
            setEditorKey((k) => k + 1);
          }}
        />
      </Drawer>
      <ConfirmDialog
        open={confirmDelete}
        message={t("kb.deleteConfirm", { title: p.title || t("kb.untitled") })}
        confirmLabel={t("kb.delete")}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          const res = await api("DELETE", `/kb/pages/${p.id}`);
          if (!res.ok) return setError(res.error);
          changed();
          navigate(p.kind === "row" && p.databaseId ? hrefFor(p.databaseId) : spaces.length > 0 ? hrefFor("").replace(/\/$/, "") : "/kb");
        }}
      />
    </article>
  );
}

export function KbLayout({ tree, children }: { tree: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid min-h-[60vh] gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-4 md:sticky md:top-0 md:max-h-[calc(100dvh-120px)] md:overflow-y-auto">{tree}</aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
