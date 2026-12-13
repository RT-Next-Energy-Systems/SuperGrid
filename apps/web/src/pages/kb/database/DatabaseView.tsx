import { Checkbox } from "@/components/ui/checkbox";
import { Dialog as KitDialog, InlineRename, useScrollStrip } from "@kit/UI";
import { useDevice } from "../../../lib/device";
// 資料庫（KB-14、ADR 0015）：檢視分頁、工具列（篩選、排序、分組、屬性、搜尋）、各種版面，以及列的側邊預覽。
import { Select } from "../../../components/app/Select";
import { ConfirmDialog } from "../../../components/app/ConfirmDialog";
import { type Glyph, G, viewGlyph } from "../../../components/app/glyphs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MenuItem, MenuSeparator, Popover } from "../../../components/app/Popover";
import { button } from "../../../components/app/styles";
import { Pager, PAGE_SIZE, usePage } from "../../../components/app/Pager";
import { Drawer, ErrorText, LoadError, Skeleton } from "../../../components/app/ui";
import { errorMessage, t } from "../../../i18n";
import { type ApiError, api } from "../../../lib/api";
import type { Me } from "../../../lib/auth-client";
import { navigate } from "../../../lib/router";
import { sameJson } from "../../../lib/sameJson";
import { showToast } from "../../../lib/toast";
import { copyText } from "../../../lib/clipboard";
import { useApi } from "../../../lib/use-api";
import { KbEditor } from "../Editor";
import { BoardView, CalendarView, GalleryView, ListView } from "./OtherViews";
import { DbContext, type DbContextValue, type PersonInfo } from "./context";
import { ChartView } from "./ChartView";
import { AutomationsMenu } from "./Automations";
import { ColorRulesMenu, FilterChips, FilterMenu, GroupMenu, LayoutMenu, PropertiesMenu, SortMenu, countConditions } from "./menus";
import { makeOps } from "./ops";
import { RowProperties } from "./RowPanel";
import { TableView } from "./TableView";
import { FormView } from "./FormView";
import { TimelineView } from "./Timeline";
import {
  BOARD_GROUPABLE,
  COMPUTED,
  type DbMeta,
  type FilterGroup,
  OPS_BY_KIND,
  type QueryResult,
  type Row,
  type SortSpec,
  type View,
  type ViewConfig,
  type ViewType,
  VIEW_TYPES,
  opKind,
  parseCsv,
  titleProp,
  toCsv,
} from "./types";
import { isCommitEnter } from "../../../lib/keys";

const VIEW_ICONS: Record<ViewType, Glyph> = { table: viewGlyph("table"), board: viewGlyph("board"), list: viewGlyph("list"), gallery: viewGlyph("gallery"), calendar: viewGlyph("calendar"), timeline: viewGlyph("timeline"), form: viewGlyph("form"), chart: viewGlyph("chart") };
const EMPTY_FILTER: FilterGroup = { op: "and", children: [] };

function ToolbarButton({ label, active = false, count, icon: Icon, onClick, innerRef }: { label: string; active?: boolean; count?: number; icon: typeof G.filter; onClick: () => void; innerRef?: (el: HTMLButtonElement | null) => void }) {
  return (
    <button
      ref={innerRef}
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
      className={`ctl relative inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-1.5 text-sm transition-colors duration-120 ease-out hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground"}`}
    >
      <Icon size={16} aria-hidden />
      <span className="sr-only">{label}</span>
      {count ? <span className="rounded-full bg-primary px-1.5 text-2xs tabular-nums text-primary-foreground">{count}</span> : null}
    </button>
  );
}

type PanelName = "filter" | "sort" | "group" | "props" | "layout" | "more" | "colors" | "automations" | "newView" | "viewMenu" | "template" | null;

export function DatabaseView({ databaseId, me, hrefFor, onTreeChanged, embedded = false, initialViewId = null, onViewChange }: { databaseId: string; me: Pick<Me, "id" | "name">; hrefFor: (id: string) => string; onTreeChanged?: () => void; /** 嵌在頁面裡：檢視由頁面節點記住，不寫 sessionStorage。 */ embedded?: boolean; initialViewId?: string | null; onViewChange?: (viewId: string) => void }) {
  const metaState = useApi<DbMeta>(`/kb/databases/${databaseId}`);
  const peopleState = useApi<{ users: PersonInfo[] }>("/users");
  // 「複製檢視連結」的網址帶 ?view=，開啟時優先用它（Notion 的 ?v=）。
  const [viewId, setViewId] = useState<string | null>(() => { if (embedded) return initialViewId; const fromUrl = new URLSearchParams(window.location.search).get("view"); if (fromUrl) return fromUrl; try { return sessionStorage.getItem(`db-view:${databaseId}`); } catch { return null; } });
  const [draft, setDraft] = useState<Partial<ViewConfig>>({});
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loadError, setLoadError] = useState<{ error: ApiError; status: number } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [peek, setPeek] = useState<string | null>(null);
  const [confirmTemplate, setConfirmTemplate] = useState<{ id: string; name: string } | null>(null);
  const [panel, setPanel] = useState<PanelName>(null);
  /** 從膠囊列或「檢視設定」開啟子選單時，選單錨定在那裡，而不是工具列的圖示。 */
  const [panelAt, setPanelAt] = useState<HTMLElement | null>(null);
  const openFrom = (name: PanelName, at: HTMLElement | null) => { setPanelAt(at); setPanel(name); };
  const { isPhone } = useDevice();
  const [error, setError] = useState<ApiError | null>(null);
  const anchors = useRef<Record<string, HTMLElement | null>>({});
  const setAnchor = (name: string) => (el: HTMLElement | null) => { anchors.current[name] = el; };
  const seq = useRef(0);
  const revisionRef = useRef<string | null>(null);
  const persistTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const fileInput = useRef<HTMLInputElement>(null);

  const meta = metaState.state.status === "ready" ? metaState.state.data : null;
  const view: View | null = meta ? (meta.views.find((v) => v.id === viewId) ?? meta.views[0] ?? null) : null;
  const viewTabsRef = useRef<HTMLDivElement>(null);
  const viewTabsOverflow = useScrollStrip(viewTabsRef, '[data-active="true"]', view?.id, meta?.views.length ?? 0);
  const config: ViewConfig = useMemo(() => (view ? { ...view.config, ...draft } : {}), [view, draft]);
  const canEdit = meta?.canEdit ?? false;

  useEffect(() => { setDraft({}); setSelected(new Set()); }, [view?.id]);
  useEffect(() => {
    if (!view) return;
    if (embedded) { if (view.id !== initialViewId) onViewChange?.(view.id); return; }
    try { sessionStorage.setItem(`db-view:${databaseId}`, view.id); } catch { /* 無痕模式 */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.id, databaseId]);

  const report = useCallback((e: ApiError) => showToast({ message: errorMessage(e), tone: "error" }), []);

  const allRows = useMemo(() => result?.rows ?? [], [result]);
  // 表格、清單、圖庫超過 20 列就分頁（頁碼放網址 ?dbpage=，ux-guidelines、ADR 0044）；有子項目時以頂層列分頁，子項目跟著父項目。看板、日曆、時間軸、表單要看全貌，不分頁。
  const pageable = view?.type === "table" || view?.type === "list" || view?.type === "gallery";
  const subCfg = config.subItems && meta?.subItems && !config.group ? meta.subItems : null;
  const units = useMemo(() => {
    if (!subCfg) return allRows.map((r) => [r]);
    const ids = new Set(allRows.map((r) => r.id));
    const kids = new Map<string, Row[]>();
    const roots: Row[] = [];
    for (const r of allRows) {
      const parent = (r.cells[subCfg.parentPropertyId] as string[] | null)?.[0];
      if (parent && ids.has(parent)) kids.set(parent, [...(kids.get(parent) ?? []), r]);
      else roots.push(r);
    }
    const family = (r: Row, seen = new Set<string>()): Row[] => {
      if (seen.has(r.id)) return [];
      seen.add(r.id);
      return [r, ...(kids.get(r.id) ?? []).flatMap((k) => family(k, seen))];
    };
    return roots.map((r) => family(r));
  }, [allRows, subCfg]);
  // 沒有子項目的表格、清單、圖庫由伺服器分頁：只傳這一頁（查詢帶 offset／limit），總數用 matched。
  // 有子項目時要把子列跟著父列排在一起，需要全部的列，仍在前端分頁。
  const serverPaged = pageable && !subCfg;
  const pg = usePage(serverPaged ? (result?.matched ?? 0) : pageable ? units.length : 0, PAGE_SIZE, "dbpage");
  const rows = useMemo(() => (serverPaged ? allRows : pageable ? units.slice(pg.from, pg.to).flat() : allRows), [serverPaged, pageable, units, pg.from, pg.to, allRows]);
  const rowsById = useMemo(() => new Map(allRows.map((r) => [r.id, r] as const)), [allRows]);

  // ----- 查詢 -----
  const queryKey = view ? JSON.stringify([view.id, config.filter, config.sorts, search, serverPaged ? pg.from : null]) : "";
  const reloadRows = useCallback(async () => {
    if (!view) return;
    const id = ++seq.current;
    // 帶上一次的 revision：伺服器確認沒有變化就只回 { unchanged }，不重算也不傳整包（每 5 秒輪詢的主要成本）。
    const res = await api<QueryResult & { unchanged?: boolean; revision?: string }>("POST", `/kb/databases/${databaseId}/query`, { viewId: view.id, filter: config.filter ?? EMPTY_FILTER, sorts: config.sorts ?? [], search: search || undefined, revision: revisionRef.current ?? undefined, ...(serverPaged ? { offset: pg.from, limit: PAGE_SIZE } : {}) });
    if (id !== seq.current) return;
    if (res.ok) {
      setLoadError(null);
      if (res.data.unchanged) return;
      const { revision, unchanged: _unchanged, ...data } = res.data;
      revisionRef.current = revision ?? null;
      // 內容沒變就沿用原本的 state，整張表不必重新繪製。
      setResult((prev) => (sameJson(prev, data) ? prev : data));
    } else { revisionRef.current = null; setLoadError({ error: res.error, status: res.status }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [databaseId, queryKey]);

  useEffect(() => { void reloadRows(); }, [reloadRows]);
  // 其他人的修改：每 5 秒、或視窗重新取得焦點時更新（KB-30）。
  useEffect(() => {
    const tick = () => { if (!document.hidden) void reloadRows(); };
    const id = setInterval(tick, 5_000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(id); window.removeEventListener("focus", tick); };
  }, [reloadRows]);


  // ----- 檢視設定 -----
  const updateConfig = useCallback(async (patch: Partial<ViewConfig>) => {
    if (!view || !meta) return;
    const next = { ...view.config, ...draft, ...patch } as ViewConfig;
    for (const k of Object.keys(next) as (keyof ViewConfig)[]) if (next[k] === undefined) delete next[k];
    // 檢視鎖定（Notion 的 Lock view）：鎖定後篩選、排序等變更只在自己的畫面暫時生效，不寫回檢視。
    if (!canEdit || (view.config.locked && !("locked" in patch))) { setDraft((d) => ({ ...d, ...patch })); return; }
    metaState.setState({ status: "ready", data: { ...meta, views: meta.views.map((v) => (v.id === view.id ? { ...v, config: next } : v)) } });
    setDraft({});
    // 畫面立即更新；寫入伺服器依檢視各自合併成最後一次，避免切檢視時取消前一個檢視的儲存。
    const viewIdNow = view.id;
    const prevTimer = persistTimers.current.get(viewIdNow);
    if (prevTimer) clearTimeout(prevTimer);
    persistTimers.current.set(
      viewIdNow,
      setTimeout(async () => {
        persistTimers.current.delete(viewIdNow);
        const res = await api("PATCH", `/kb/databases/${databaseId}/views/${viewIdNow}`, { config: next });
        if (!res.ok) { report(res.error); void metaState.reload(); }
      }, 300),
    );
  }, [view, meta, draft, canEdit, databaseId, metaState, report]);

  // ----- 列的操作 -----
  const title = meta ? titleProp(meta.properties) : null;

  // 還原／重做（Ctrl/Cmd+Z、Shift+Ctrl/Cmd+Z、Ctrl+Y）：只記儲存格編輯，各存最近 50 筆。
  const history = useRef<{ undo: { rowId: string; before: Record<string, unknown>; after: Record<string, unknown> }[]; redo: { rowId: string; before: Record<string, unknown>; after: Record<string, unknown> }[] }>({ undo: [], redo: [] });
  const rowsRef = useRef(rowsById);
  rowsRef.current = rowsById;

  const setCells = useCallback(async (rowId: string, cells: Record<string, unknown>, record = true) => {
    if (!meta) return false;
    const prev = rowsRef.current.get(rowId);
    const before = Object.fromEntries(Object.keys(cells).map((k) => [k, prev?.cells[k] ?? null]));
    // 樂觀更新：先改畫面，失敗再還原。計算型屬性等伺服器回傳。
    setResult((r) => r && { ...r, rows: r.rows.map((x) => (x.id === rowId ? { ...x, cells: { ...x.cells, ...cells } } : x)) });
    const res = await api("PATCH", `/kb/databases/${databaseId}/rows/${rowId}`, { cells });
    if (!res.ok) { report(res.error); await reloadRows(); return false; }
    if (record && prev && !sameJson(before, Object.fromEntries(Object.keys(cells).map((k) => [k, cells[k] ?? null])))) {
      history.current.undo = [...history.current.undo.slice(-49), { rowId, before, after: cells }];
      history.current.redo = [];
    }
    await reloadRows();
    return true;
  }, [meta, databaseId, report, reloadRows]);

  useEffect(() => {
    if (!canEdit) return;
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const el = document.activeElement as HTMLElement | null;
      // 只在表格的儲存格上作用；文字輸入中交給瀏覽器自己的還原。
      if (!el || !el.closest('[role="grid"]') || el.matches("input, textarea, [contenteditable='true']")) return;
      if (!el.closest(`[data-db-id="${databaseId}"]`) && !document.querySelector(`[role="grid"]`)) return;
      const redo = key === "y" || e.shiftKey;
      const stack = redo ? history.current.redo : history.current.undo;
      const step = stack.pop();
      if (!step) return;
      e.preventDefault();
      if (redo) history.current.undo.push(step);
      else history.current.redo.push(step);
      void setCells(step.rowId, redo ? step.after : step.before, false).then((ok) => ok && showToast({ message: t(redo ? "db.redone" : "db.undone") }));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, databaseId, setCells]);

  const setTitle = useCallback(async (rowId: string, text: string) => {
    if (!title) return false;
    setResult((r) => r && { ...r, rows: r.rows.map((x) => (x.id === rowId ? { ...x, cells: { ...x.cells, [title.id]: text } } : x)) });
    const res = await api("PATCH", `/kb/databases/${databaseId}/rows/${rowId}`, { title: text });
    if (!res.ok) { report(res.error); await reloadRows(); return false; }
    await reloadRows();
    onTreeChanged?.();
    return true;
  }, [title, databaseId, report, reloadRows, onTreeChanged]);

  const addRow = useCallback(async (cells: Record<string, unknown> = {}) => {
    const res = await api<{ id: string }>("POST", `/kb/databases/${databaseId}/rows`, { cells });
    if (!res.ok) { report(res.error); return null; }
    await reloadRows();
    return res.data.id;
  }, [databaseId, report, reloadRows]);

  const deleteRows = useCallback(async (ids: string[]) => {
    const res = await api("POST", `/kb/databases/${databaseId}/rows/bulk`, { action: "delete", ids });
    if (!res.ok) return report(res.error);
    setSelected(new Set());
    await reloadRows();
    showToast({
      message: t("db.rowsDeleted", { n: ids.length }),
      action: { label: t("db.undo"), run: async () => { await api("POST", `/kb/databases/${databaseId}/rows/bulk`, { action: "restore", ids }); await reloadRows(); } },
    });
  }, [databaseId, report, reloadRows]);

  const duplicateRow = useCallback(async (id: string) => {
    const res = await api("POST", `/kb/databases/${databaseId}/rows/${id}/duplicate`);
    if (!res.ok) return report(res.error);
    await reloadRows();
  }, [databaseId, report, reloadRows]);

  const moveRow = useCallback(async (id: string, targetId: string | null, after: boolean) => {
    const res = await api("POST", `/kb/databases/${databaseId}/rows/${id}/move`, { targetId, after });
    if (!res.ok) return report(res.error);
    await reloadRows();
  }, [databaseId, report, reloadRows]);

  const reloadMeta = useCallback(() => { void metaState.reload(); void reloadRows(); }, [metaState, reloadRows]);

  async function saveTemplate(rowId: string) {
    const row = rowsById.get(rowId);
    const name = String((title && row?.cells[title.id]) || "").trim() || t("db.template.untitled", { n: (meta?.templates.length ?? 0) + 1 });
    const res = await api("POST", `/kb/databases/${databaseId}/templates`, { rowId, name });
    if (!res.ok) return report(res.error);
    await metaState.reload();
    showToast({ message: t("db.template.saved", { name }) });
  }

  async function addFromTemplate(templateId: string) {
    const res = await api<{ id: string }>("POST", `/kb/databases/${databaseId}/rows`, { templateId });
    if (!res.ok) return report(res.error);
    await reloadRows();
    setPeek(res.data.id);
  }

  async function deleteTemplate(templateId: string) {
    const res = await api("DELETE", `/kb/databases/${databaseId}/templates/${templateId}`);
    if (!res.ok) return report(res.error);
    await metaState.reload();
  }

  async function enableSubItems() {
    const res = await api("POST", `/kb/databases/${databaseId}/sub-items`);
    if (!res.ok) return report(res.error);
    await metaState.reload();
    await updateConfig({ subItems: true });
    await reloadRows();
  }

  const ctx: DbContextValue | null = useMemo(() => {
    if (!meta || !result) return null;
    return {
      meta,
      canEdit,
      refs: result.refs,
      people: peopleState.state.status === "ready" ? peopleState.state.data.users : [],
      setCells,
      setTitle,
      ...makeOps(meta, () => void metaState.reload(), report),
      openRow: (id: string) => (view?.config.openAs === "page" ? navigate(hrefFor(id)) : setPeek(id)),
      reportError: report,
      refresh: reloadRows,
      async runButton(rowId: string, propertyId: string) {
        const res = await api("POST", `/kb/databases/${databaseId}/rows/${rowId}/buttons/${propertyId}`);
        if (!res.ok) { report(res.error); return false; }
        await reloadRows();
        return true;
      },
      rowsById,
    };
  }, [meta, result, canEdit, peopleState, setCells, setTitle, metaState, report, rowsById, reloadRows, databaseId]);

  // ----- 檢視管理 -----
  // 個人檢視（Notion 的 Personal view）：只有建立的人看得到；config.ownerId 由伺服器驗證必須是本人。
  const [personalNew, setPersonalNew] = useState(false);
  async function createView(type: ViewType) {
    if (!meta) return;
    const props = meta.properties;
    const group = type === "board" ? props.find((p) => p.type === "status") ?? props.find((p) => BOARD_GROUPABLE.has(p.type)) : undefined;
    const date = type === "calendar" || type === "timeline" ? props.find((p) => p.type === "date") : undefined;
    const res = await api<View>("POST", `/kb/databases/${databaseId}/views`, {
      name: t(`db.view.${type}` as any),
      type,
      config: { ...(personalNew ? { ownerId: me.id } : {}), ...(group ? { group: { propertyId: group.id, sort: "manual", hideEmpty: false, hiddenGroups: [] } } : {}), ...(date ? { dateProperty: date.id } : {}) },
    });
    if (!res.ok) return report(res.error);
    await metaState.reload();
    setViewId(res.data.id);
    setPanel(null);
  }

  // 刪除檢視可復原（UX-2）：直接刪除並給「復原」；復原是用同樣的名稱、類型與設定重新建立。資料列不受影響。
  async function deleteView() {
    if (!view) return;
    const gone = { name: view.name, type: view.type, config: view.config };
    const res = await api("DELETE", `/kb/databases/${databaseId}/views/${view.id}`);
    if (!res.ok) return report(res.error);
    setViewId(null);
    await metaState.reload();
    showToast({
      message: t("db.viewDeleted", { name: gone.name }),
      action: {
        label: t("db.undo"),
        run: async () => {
          const back = await api<View>("POST", `/kb/databases/${databaseId}/views`, gone);
          if (!back.ok) {
            report(back.error);
            return;
          }
          await metaState.reload();
          setViewId(back.data.id);
        },
      },
    });
  }

  async function patchView(patch: { name?: string; type?: ViewType }) {
    if (!view) return;
    const res = await api("PATCH", `/kb/databases/${databaseId}/views/${view.id}`, patch);
    if (!res.ok) return report(res.error);
    await metaState.reload();
  }

  async function exportCsv() {
    const res = await api<{ header: string[]; lines: string[][] }>("GET", `/kb/databases/${databaseId}/export`);
    if (!res.ok) return report(res.error);
    const blob = new Blob([toCsv([res.data.header, ...res.data.lines])], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${meta?.title || "database"}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /** 匯出為 NocoDB「從 JSON 匯入」可直接讀的格式：物件陣列，欄名就是屬性名稱（#23）。 */
  async function exportNocoDb() {
    const res = await api<{ header: string[]; lines: string[][] }>("GET", `/kb/databases/${databaseId}/export`);
    if (!res.ok) return report(res.error);
    const rows = res.data.lines.map((line) => Object.fromEntries(res.data.header.map((h, i) => [h, line[i] ?? ""])));
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${meta?.title || "database"}.nocodb.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importCsv(file: File) {
    const table = parseCsv(await file.text());
    const res = await api<{ created: number; failed?: number[] }>("POST", `/kb/databases/${databaseId}/import`, { table });
    if (!res.ok) return setError(res.error);
    setError(null);
    await metaState.reload();
    await reloadRows();
    const failed = res.data.failed ?? [];
    // 有失敗的列要講清楚是哪幾行（最多列 10 個），不再只顯示成功的數量。
    if (failed.length) showToast({ message: t("db.importedPartial", { n: res.data.created, m: failed.length, rows: failed.slice(0, 10).join("、") + (failed.length > 10 ? "…" : "") }), tone: "error" });
    else showToast({ message: t("db.imported", { n: res.data.created }) });
  }

  if (metaState.state.status === "loading") return <Skeleton rows={6} height="h-8" />;
  if (metaState.state.status === "error") return <LoadError error={metaState.state.error} httpStatus={metaState.state.httpStatus} onRetry={() => void metaState.reload()} />;
  if (!meta || !view) return null;

  const sorts: SortSpec[] = config.sorts ?? [];
  const filterCount = countConditions(config.filter);
  const manualOrder = sorts.length === 0 && !config.group && filterCount === 0 && !search;
  const props = meta.properties;
  const ViewIcon = VIEW_ICONS[view.type];

  const closePeek = () => { setPeek(null); void reloadRows(); onTreeChanged?.(); };
  const peekTitle = peek ? String(rowsById.get(peek)?.cells[title?.id ?? ""] || t("kb.untitled")) : "";
  const peekBody = peek && (
    <div className="flex flex-col gap-3">
      <button type="button" className={`${button.sm.secondary} self-start`} onClick={() => { const id = peek; setPeek(null); navigate(hrefFor(id)); }}>{t("db.openAsPage")}</button>
      <RowTitle key={peek} databaseId={databaseId} rowId={peek} canEdit={canEdit} onSaved={() => void reloadRows()} />
      <RowProperties databaseId={databaseId} rowId={peek} onChanged={() => void reloadRows()} />
      <KbEditor key={peek} pageId={peek} user={{ id: me.id, name: me.name }} canEdit={canEdit} />
    </div>
  );

  const common = {
    view, config, props, rows, refs: result?.refs ?? { users: {}, rows: {} }, canEdit, manualOrder, selected, setSelected,
    addRow, deleteRows, duplicateRow, moveRow, updateConfig, reloadMeta, saveTemplate, subItems: meta.subItems,
  };

  const filterByProperty = (id: string) => {
    const prop = props.find((x) => x.id === id);
    if (!prop) return;
    const kind = opKind(prop.type, prop);
    const ops = OPS_BY_KIND[kind];
    if (!ops || ops.length === 0) return;
    const op = ops[0]!;
    const value = kind === "checkbox" ? true : kind === "date" ? { mode: "relative", preset: "today" } : kind === "number" ? undefined : "";
    const group = config.filter ?? EMPTY_FILTER;
    void updateConfig({ filter: { ...group, children: [...group.children, { propertyId: id, op, value }] } });
    setPanel("filter");
  };

  return (
    <section aria-label={meta.title || t("kb.untitled")} className="flex min-w-0 flex-col gap-2">
      {/* 嵌在頁面裡時（Notion 的行內資料庫）：標題列顯示資料庫名稱，點了以整頁開啟。 */}
      {embedded && (
        <a
          href={hrefFor(databaseId)}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.button !== 0) return;
            e.preventDefault();
            navigate(hrefFor(databaseId));
          }}
          title={t("db.embed.openFull")}
          className="group/dbtitle inline-flex min-h-8 w-fit max-w-full items-center gap-1.5 rounded-md px-1 text-base font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <G.database size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          <span className="truncate">{meta.title || t("kb.untitled")}</span>
          <G.external size={14} aria-hidden className="shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/dbtitle:opacity-100 group-focus-visible/dbtitle:opacity-100 pointer-coarse:opacity-100" />
        </a>
      )}
      {!embedded && (canEdit || meta.description) && <DbDescription key={meta.id} databaseId={databaseId} value={meta.description ?? ""} canEdit={canEdit} onError={report} />}
      {/* 檢視分頁與工具列（單列對齊 Notion：左側膠囊檢視頁籤、右側精簡圖示工具列與新建鈕） */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div ref={viewTabsRef} data-overflow={viewTabsOverflow} role="tablist" aria-label={t("db.views")} className="ui-scrollstrip no-scrollbar relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain">
          {meta.views.map((v) => {
            const Icon = VIEW_ICONS[v.type];
            const active = v.id === view.id;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                ref={active ? setAnchor("viewTab") : undefined}
                onClick={() => (active && canEdit ? setPanel(panel === "viewMenu" ? null : "viewMenu") : setViewId(v.id))}
                className={`ctl inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-colors duration-120 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}
              >
                <Icon size={15} aria-hidden />
                {v.name}
              </button>
            );
          })}
          {canEdit && (
            <button type="button" ref={setAnchor("newView")} aria-label={t("db.newView")} title={t("db.newView")} onClick={() => setPanel(panel === "newView" ? null : "newView")} className="ctl-xs hit-ext inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              <G.add size={15} aria-hidden />
            </button>
          )}
        </div>

        {/* 右側精簡圖示工具列 */}
        <div className="flex shrink-0 flex-wrap items-center gap-0.5">
          {view.type !== "form" && <ToolbarButton label={t("db.filter")} icon={G.filter} count={filterCount} active={filterCount > 0} innerRef={setAnchor("filter")} onClick={() => { setPanelAt(null); setPanel(panel === "filter" ? null : "filter"); }} />}
          {view.type !== "form" && <ToolbarButton label={t("db.sort")} icon={G.sort} count={sorts.length} active={sorts.length > 0} innerRef={setAnchor("sort")} onClick={() => { setPanelAt(null); setPanel(panel === "sort" ? null : "sort"); }} />}
          {canEdit && view.type !== "form" && <ToolbarButton label={t("db.auto")} icon={G.button} active={panel === "automations"} innerRef={setAnchor("automations")} onClick={() => { setPanelAt(null); setPanel(panel === "automations" ? null : "automations"); }} />}
          {view.type !== "calendar" && view.type !== "timeline" && view.type !== "form" && <ToolbarButton label={t("db.group")} icon={G.group} active={Boolean(config.group)} innerRef={setAnchor("group")} onClick={() => { setPanelAt(null); setPanel(panel === "group" ? null : "group"); }} />}
          {searching || search ? (
            <span className="ctl flex h-8 items-center gap-1 rounded-md border border-input px-2">
              <G.search size={15} aria-hidden className="text-muted-foreground" />
              <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => !search && setSearching(false)} onKeyDown={(e) => { if (e.key === "Escape") { setSearch(""); setSearching(false); } }} placeholder={t("db.search")} aria-label={t("db.search")} className="w-32 bg-transparent text-sm outline-none" />
              <button type="button" aria-label={t("db.clear")} onClick={() => { setSearch(""); setSearching(false); }} className="hit-ext inline-flex size-(--control-h-s) items-center justify-center rounded-md text-muted-foreground hover:text-foreground"><G.close size={15} aria-hidden /></button>
            </span>
          ) : <ToolbarButton label={t("db.search")} icon={G.search} onClick={() => setSearching(true)} />}
          {view.type !== "calendar" && view.type !== "timeline" && view.type !== "form" && <ToolbarButton label={t("db.properties")} icon={G.properties} count={config.hidden?.length} innerRef={setAnchor("props")} onClick={() => { setPanelAt(null); setPanel(panel === "props" ? null : "props"); }} />}
          <ToolbarButton label={t("db.layout")} icon={G.layout} innerRef={setAnchor("layout")} onClick={() => { setPanelAt(null); setPanel(panel === "layout" ? null : "layout"); }} />
          <ToolbarButton label={t("db.viewSettings")} icon={G.more} innerRef={setAnchor("more")} onClick={() => { setPanelAt(null); setPanel(panel === "more" ? null : "more"); }} />
          {canEdit && view.type !== "form" && (
            <span className="ml-1 inline-flex">
              <button type="button" className={`${button.sm.primary} rounded-r-none`} onClick={() => void addRow().then((id) => id && setPeek(view.type === "table" ? null : id))}>{t("db.newRow")}</button>
              <button type="button" ref={setAnchor("template")} aria-label={t("db.template.new")} title={t("db.template.new")} aria-haspopup="dialog" onClick={() => setPanel(panel === "template" ? null : "template")} className={`${button.sm.primary} rounded-l-none border-l border-primary-foreground/30 px-2`}><G.chevronDown size={15} aria-hidden /></button>
            </span>
          )}
        </div>
      </div>

      <ErrorText error={error} />
      {!canEdit && (filterCount > 0 || sorts.length > 0 || Object.keys(draft).length > 0) && <p className="text-xs text-muted-foreground">{t("db.draftNotice")}</p>}

      {/* 選取列的操作：浮動在畫面底部，捲動長表格時一直看得到（ux-guidelines：批次操作要有浮動操作列） */}
      {selected.size > 0 && (
        <div role="status" className="fixed inset-x-4 bottom-[max(16px,env(safe-area-inset-bottom),calc(var(--bottom-nav-h,0px)+8px))] z-30 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center justify-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-lg print:hidden">
          <span>{t("db.selectedCount", { n: selected.size })}</span>
          <button type="button" className={button.sm.danger} onClick={() => void deleteRows([...selected])}><G.remove size={16} aria-hidden />{t("db.deleteRow")}</button>
          <button type="button" className={button.sm.ghost} onClick={() => setSelected(new Set())}>{t("db.cancelSelection")}</button>
        </div>
      )}

      {loadError ? <LoadError error={loadError.error} httpStatus={loadError.status} onRetry={() => void reloadRows()} /> : !ctx ? <Skeleton rows={6} height="h-9" /> : (
        <DbContext.Provider value={ctx}>
          {view.type !== "form" && (filterCount > 0 || sorts.length > 0) && <FilterChips props={props} filter={config.filter} sorts={sorts} onFilter={(filter) => void updateConfig({ filter })} onOpenSort={(el) => openFrom("sort", el)} />}
          {view.type === "table" && <TableView {...common} onFilterProperty={filterByProperty} onSortProperty={(id, direction) => void updateConfig({ sorts: [{ propertyId: id, direction }] })} onHideProperty={(id) => void updateConfig({ hidden: [...(config.hidden ?? []), id] })} />}
          {view.type === "board" && <BoardView {...common} />}
          {view.type === "list" && <ListView {...common} />}
          {view.type === "gallery" && <GalleryView {...common} />}
          {view.type === "calendar" && <CalendarView {...common} />}
          {view.type === "timeline" && <TimelineView {...common} />}
          {view.type === "form" && <FormView {...common} />}
          {view.type === "chart" && <ChartView {...common} />}
          {pageable && <Pager {...pg} total={serverPaged ? (result?.matched ?? 0) : units.length} />}
          {result?.truncated && <p className="text-xs text-muted-foreground">{t("db.truncated")}</p>}
          {result && result.matched !== result.total && <p className="text-xs tabular-nums text-muted-foreground">{t("db.matched", { n: result.matched, total: result.total })}</p>}

          {/* 彈出的選單 */}
          {panel === "filter" && <FilterMenu anchor={panelAt ?? anchors.current.filter ?? null} props={props} value={config.filter} onChange={(filter) => void updateConfig({ filter })} onClose={() => setPanel(null)} />}
          {panel === "sort" && <SortMenu anchor={panelAt ?? anchors.current.sort ?? null} props={props} value={sorts} onChange={(s) => void updateConfig({ sorts: s.length ? s : undefined })} onClose={() => setPanel(null)} />}
          {panel === "group" && <GroupMenu anchor={panelAt ?? anchors.current.group ?? null} props={props} view={{ ...view, config }} onChange={(group) => void updateConfig({ group })} onClose={() => setPanel(null)} />}
          {panel === "props" && <PropertiesMenu anchor={panelAt ?? anchors.current.props ?? null} props={props} config={config} canEdit={canEdit} onChange={(patch) => void updateConfig(patch)} onClose={() => setPanel(null)} />}
          {panel === "layout" && <LayoutMenu databaseId={databaseId} anchor={panelAt ?? anchors.current.layout ?? null} props={props} hasSubItems={Boolean(meta.subItems)} onEnableSubItems={enableSubItems} canEdit={canEdit} view={{ ...view, config }} onChange={(patch) => void updateConfig(patch)} onClose={() => setPanel(null)} />}
          {panel === "template" && (
            <Popover anchor={anchors.current.template ?? null} open onClose={() => setPanel(null)} width={260} label={t("db.template.new")}>
              <p className="px-2 py-1 text-xs text-muted-foreground">{t("db.template.new")}</p>
              {meta.templates.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("db.template.empty")}</p>}
              {meta.templates.map((tpl) => (
                <div key={tpl.id} className="group/tpl flex items-center rounded-md hover:bg-accent">
                  <button type="button" className="h-8 min-w-0 flex-1 truncate px-2 text-left text-sm" onClick={() => { setPanel(null); void addFromTemplate(tpl.id); }}>{tpl.name}</button>
                  {canEdit && (
                    <Select size="sm" className="w-24" aria-label={t("db.template.repeat", { name: tpl.name })} value={tpl.recurrence?.every ?? ""} onChange={async (e) => { const every = e.target.value; const res = await api("PUT", `/kb/databases/${databaseId}/templates/${tpl.id}/recurrence`, { recurrence: every ? { every, ...(every === "week" ? { weekday: 1 } : {}) } : null }); if (!res.ok) return report(res.error); await metaState.reload(); }}>
                      <option value="">{t("db.template.repeat.none")}</option>
                      <option value="day">{t("db.template.repeat.day")}</option>
                      <option value="week">{t("db.template.repeat.week")}</option>
                      <option value="month">{t("db.template.repeat.month")}</option>
                    </Select>
                  )}
                  <button type="button" aria-label={t("db.template.delete", { name: tpl.name })} title={t("db.template.delete", { name: tpl.name })} onClick={() => setConfirmTemplate({ id: tpl.id, name: tpl.name })} className="hit-ext mr-1 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-background focus-visible:opacity-100 group-hover/tpl:opacity-100 pointer-coarse:opacity-100"><G.remove size={14} aria-hidden /></button>
                </div>
              ))}
            </Popover>
          )}
          {/* 範本刪除不可復原（UX-2），先確認。放在浮層外：浮層關掉時對話框不跟著卸載。 */}
          <ConfirmDialog
            open={Boolean(confirmTemplate)}
            message={t("task.template.deleteConfirm", { name: confirmTemplate?.name ?? "" })}
            confirmLabel={t("task.template.delete")}
            onCancel={() => setConfirmTemplate(null)}
            onConfirm={async () => {
              const target = confirmTemplate;
              setConfirmTemplate(null);
              if (target) await deleteTemplate(target.id);
            }}
          />
          {panel === "automations" && <AutomationsMenu anchor={panelAt ?? anchors.current.automations ?? anchors.current.more ?? null} databaseId={databaseId} props={props} onClose={() => setPanel(null)} />}
          {panel === "colors" && <ColorRulesMenu anchor={anchors.current.more ?? null} props={props} value={config.colorRules ?? []} onChange={(colorRules) => void updateConfig({ colorRules })} onClose={() => setPanel(null)} />}
          {/* 檢視設定（Notion 的 View settings）：一個面板列出這個檢視的所有設定，點了開對應的子選單；下半是資料庫層級的動作。 */}
          {panel === "more" && (
            <Popover anchor={anchors.current.more ?? null} open onClose={() => setPanel(null)} width={260} label={t("db.viewSettings")}>
              <p className="px-2 pb-1 pt-1 text-xs text-muted-foreground">{t("db.viewSettings")}</p>
              <MenuItem icon={<G.layout size={16} />} trailing={<span className="text-xs text-muted-foreground">{t(`db.view.${view.type}` as any)}</span>} onClick={() => openFrom("layout", anchors.current.more ?? null)}>{t("db.layout")}</MenuItem>
              {view.type !== "calendar" && view.type !== "timeline" && view.type !== "form" && <MenuItem icon={<G.properties size={16} />} trailing={<span className="text-xs tabular-nums text-muted-foreground">{props.length - (config.hidden?.length ?? 0)}</span>} onClick={() => openFrom("props", anchors.current.more ?? null)}>{t("db.properties")}</MenuItem>}
              {view.type !== "form" && <MenuItem icon={<G.filter size={16} />} trailing={filterCount ? <span className="text-xs tabular-nums text-muted-foreground">{filterCount}</span> : undefined} onClick={() => openFrom("filter", anchors.current.more ?? null)}>{t("db.filter")}</MenuItem>}
              {view.type !== "form" && <MenuItem icon={<G.sort size={16} />} trailing={sorts.length ? <span className="max-w-24 truncate text-xs text-muted-foreground">{sorts.length === 1 ? (props.find((x) => x.id === sorts[0]!.propertyId)?.name ?? "") : t("db.sort.count", { n: sorts.length })}</span> : undefined} onClick={() => openFrom("sort", anchors.current.more ?? null)}>{t("db.sort")}</MenuItem>}
              {view.type !== "calendar" && view.type !== "timeline" && view.type !== "form" && <MenuItem icon={<G.group size={16} />} trailing={config.group ? <span className="max-w-24 truncate text-xs text-muted-foreground">{props.find((x) => x.id === config.group!.propertyId)?.name ?? ""}</span> : undefined} onClick={() => openFrom("group", anchors.current.more ?? null)}>{t("db.group")}</MenuItem>}
              {canEdit && <MenuItem icon={<G.palette size={16} />} onClick={() => openFrom("colors", anchors.current.more ?? null)}>{t("db.colorRules")}</MenuItem>}
              {!embedded && <MenuItem icon={<G.link size={16} />} onClick={() => { setPanel(null); void copyText(`${window.location.origin}${window.location.pathname}?view=${view.id}`).then((ok) => ok && showToast({ message: t("db.viewLinkCopied") })); }}>{t("db.copyViewLink")}</MenuItem>}
              <MenuSeparator />
              {canEdit && <MenuItem icon={<G.button size={16} />} onClick={() => openFrom("automations", anchors.current.more ?? null)}>{t("db.auto")}</MenuItem>}
              <MenuItem icon={<G.download size={16} />} onClick={() => { setPanel(null); void exportCsv(); }}>{t("db.export")}</MenuItem>
              <MenuItem icon={<G.download size={16} />} onClick={() => { setPanel(null); void exportNocoDb(); }}>{t("db.exportNocoDb")}</MenuItem>
              {canEdit && <MenuItem icon={<G.upload size={16} />} onClick={() => { setPanel(null); fileInput.current?.click(); }}>{t("db.import")}</MenuItem>}
              {canEdit && <MenuItem icon={<G.lock size={16} />} onClick={() => { setPanel(null); void updateConfig({ locked: !config.locked }); }}>{config.locked ? t("db.view.unlock") : t("db.view.lock")}</MenuItem>}
            </Popover>
          )}
          {panel === "newView" && (
            <Popover anchor={anchors.current.newView ?? null} open onClose={() => setPanel(null)} width={200} label={t("db.newView")}>
              {VIEW_TYPES.map((v) => { const Icon = VIEW_ICONS[v]; return <MenuItem key={v} icon={<Icon size={16} />} onClick={() => void createView(v)}>{t(`db.view.${v}` as any)}</MenuItem>; })}
              <label className="mt-1 flex h-8 items-center gap-2 border-t border-border px-2 pt-1 text-sm"><Checkbox className="size-4" checked={personalNew} onCheckedChange={(c) => setPersonalNew(c === true)} />{t("db.view.personal")}</label>
            </Popover>
          )}
          {panel === "viewMenu" && canEdit && (
            <Popover anchor={anchors.current.viewTab ?? null} open onClose={() => setPanel(null)} width={240} label={view.name}>
              <div className="flex flex-col gap-1 p-1">
                <InlineRename value={view.name} aria-label={t("db.viewName")} placeholder={t("db.viewName")} maxLength={100} defaultEditing onSave={async (name) => void (await patchView({ name }))} className="w-full" />
                <label className="flex flex-col gap-1 px-1 text-xs text-muted-foreground">
                  {t("db.layout")}
                  <Select value={view.type} onChange={(e) => void patchView({ type: e.target.value as ViewType })} size="sm">
                    {VIEW_TYPES.map((v) => <option key={v} value={v}>{t(`db.view.${v}` as any)}</option>)}
                  </Select>
                </label>
              </div>
              <MenuSeparator />
              <MenuItem icon={<G.copy size={16} />} onClick={async () => { setPanel(null); const res = await api<View>("POST", `/kb/databases/${databaseId}/views/${view.id}/duplicate`); if (!res.ok) return report(res.error); await metaState.reload(); setViewId(res.data.id); }}>{t("db.duplicateView")}</MenuItem>
              {meta.views.length > 1 && <MenuItem danger icon={<G.remove size={16} />} onClick={() => { setPanel(null); void deleteView(); }}>{t("db.deleteView")}</MenuItem>}
            </Popover>
          )}
        </DbContext.Provider>
      )}

      <input ref={fileInput} type="file" accept=".csv,text/csv" hidden aria-label={t("db.import")} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importCsv(f); }} />

      {/* 列的預覽：側邊（Drawer）或置中（Notion 的 Center peek，手機一律用側邊的全螢幕抽屜） */}
      {view.config.openAs === "center" && !isPhone ? (
        <KitDialog open={peek !== null} title={peekTitle} onClose={closePeek} closeLabel={t("task.close")} className="w-[min(64rem,calc(100vw-2rem))]! max-w-none!">
          {peekBody}
        </KitDialog>
      ) : (
        <Drawer open={peek !== null} title={peekTitle} onClose={closePeek}>{peekBody}</Drawer>
      )}
      <span hidden><ViewIcon /></span>
    </section>
  );
}

/** 資料庫說明（Notion 的 description）：標題下一行淡色文字，直接點了編輯，離開時儲存。 */
function DbDescription({ databaseId, value, canEdit, onError }: { databaseId: string; value: string; canEdit: boolean; onError: (e: ApiError) => void }) {
  const [text, setText] = useState(value);
  const saved = useRef(value);
  async function save() {
    const next = text.trim();
    if (next === saved.current) return;
    const res = await api("PATCH", `/kb/databases/${databaseId}`, { description: next });
    if (!res.ok) { setText(saved.current); return onError(res.error); }
    saved.current = next;
  }
  return (
    <textarea
      aria-label={t("db.description")}
      placeholder={canEdit ? t("db.description.placeholder") : undefined}
      value={text}
      readOnly={!canEdit}
      rows={1}
      maxLength={2000}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => { if (e.key === "Escape") { setText(saved.current); e.currentTarget.blur(); } }}
      className="field-sizing-content w-full resize-none border-0 bg-transparent p-0 text-base text-muted-foreground md:text-sm outline-none placeholder:text-muted-foreground/50 focus:text-foreground"
    />
  );
}

/** 抽屜裡的列標題（直接編輯）。 */
function RowTitle({ databaseId, rowId, canEdit, onSaved }: { databaseId: string; rowId: string; canEdit: boolean; onSaved: () => void }) {
  const detail = useApi<{ title: string }>(`/kb/pages/${rowId}`);
  const [text, setText] = useState<string | null>(null);
  const value = text ?? (detail.state.status === "ready" ? detail.state.data.title : "");
  return (
    <input
      aria-label={t("kb.titlePlaceholder")}
      placeholder={t("kb.titlePlaceholder")}
      value={value}
      readOnly={!canEdit}
      maxLength={200}
      onChange={(e) => setText(e.target.value)}
      onBlur={async () => { if (text === null) return; const res = await api("PATCH", `/kb/databases/${databaseId}/rows/${rowId}`, { title: text }); if (res.ok) onSaved(); }}
      onKeyDown={(e) => isCommitEnter(e) && (e.currentTarget as HTMLInputElement).blur()}
      className="w-full bg-transparent text-xl font-medium outline-none placeholder:text-muted-foreground"
    />
  );
}

export { COMPUTED, type Row };
