// Git 樹狀圖（GIT-1、GIT-2、design.md 8.3）。排版由後端計算，這裡只繪製。
// 虛擬捲動：只畫可見的列；捲到底部附近自動載入下一批約 100 筆（design.md 第 12 節）。
import { geo } from "@kit/UI";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";

import { ErrorText, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { useFillHeight } from "../../lib/viewport";

export interface GraphRow {
  sha: string;
  shortSha: string;
  lane: number;
  lanesIn: (string | null)[];
  lanesOut: (string | null)[];
  message: string;
  author: string;
  committedAt: string;
  parents: string[];
  refs: { kind: "branch" | "tag"; name: string }[];
}

interface GraphPage {
  total: number;
  defaultBranch: string;
  branches: string[];
  rows: GraphRow[];
}

// design.md 8.3：列高 40、欄間距 20、提交點直徑 12、連線寬 2。
const ROW = 40;
const LANE = 20;
const BATCH = 100;

function laneColor(i: number) {
  return `var(--lane-${(i % 6) + 1})`;
}

function RowGraph({ row, width }: { row: GraphRow; width: number }) {
  const x = (lane: number) => 10 + lane * LANE;
  const mid = ROW / 2;
  const parents = new Set(row.parents);
  const paths: { d: string; color: string }[] = [];
  row.lanesIn.forEach((s, k) => {
    if (!s) return;
    if (s === row.sha) paths.push({ d: `M${x(k)} 0 C${x(k)} ${mid / 2} ${x(row.lane)} ${mid / 2} ${x(row.lane)} ${mid}`, color: laneColor(k === row.lane ? k : k) });
    else paths.push({ d: `M${x(k)} 0 L${x(k)} ${mid}`, color: laneColor(k) });
  });
  row.lanesOut.forEach((s, j) => {
    if (!s) return;
    if (parents.has(s)) {
      paths.push({ d: `M${x(row.lane)} ${mid} C${x(row.lane)} ${mid + mid / 2} ${x(j)} ${mid + mid / 2} ${x(j)} ${ROW}`, color: laneColor(j) });
      // 別的欄位本來就在等這個父提交（例如 PR 分支提交併回主線）：那一欄自己的線要接著往下畫，否則主線在這一列斷開。
      if (j !== row.lane && row.lanesIn[j] === s) {
        paths.push({ d: `M${x(j)} ${mid} L${x(j)} ${ROW}`, color: laneColor(j) });
      }
    } else {
      const k = row.lanesIn.indexOf(s);
      const from = k >= 0 ? k : j;
      paths.push({ d: `M${x(from)} ${mid} C${x(from)} ${mid + mid / 2} ${x(j)} ${mid + mid / 2} ${x(j)} ${ROW}`, color: laneColor(j) });
    }
  });
  return (
    <svg width={width} height={ROW} aria-hidden className="shrink-0">
      {paths.map((p, i) => (
        <path key={i} d={p.d} stroke={p.color} strokeWidth={2} fill="none" />
      ))}
      {/* 合併提交以空心圓點區分（design.md 8.3） */}
      {row.parents.length > 1 ? (
        <circle cx={x(row.lane)} cy={mid} r={5} fill="var(--card)" stroke={laneColor(row.lane)} strokeWidth={2} />
      ) : (
        <circle cx={x(row.lane)} cy={mid} r={6} fill={laneColor(row.lane)} stroke="var(--card)" strokeWidth={2} />
      )}
    </svg>
  );
}

export function GitGraph({
  projectId,
  repoId,
  selectedSha,
  onSelect,
  minHeight = 240,
}: {
  projectId: string;
  repoId: string;
  selectedSha?: string | null;
  onSelect?: (row: GraphRow) => void;
  /** 清單高度填滿到視窗底部（Issue #69），空間不夠時不低於這個值。 */
  minHeight?: number;
}) {
  const [branch, setBranch] = useState("");
  const [rows, setRows] = useState<GraphRow[]>([]);
  const [meta, setMeta] = useState<Omit<GraphPage, "rows"> | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [active, setActive] = useState(0);
  const loading = useRef(false);
  const seq = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const height = useFillHeight(scroller, minHeight, meta !== null);

  const load = useCallback(
    async (offset: number) => {
      if (offset > 0 && loading.current) return;
      const reqId = ++seq.current;
      loading.current = true;
      if (offset === 0) setError(null);
      const q = new URLSearchParams({ offset: String(offset), limit: String(BATCH) });
      if (branch) q.set("branch", branch);
      const res = await api<GraphPage>("GET", `/projects/${projectId}/repos/${repoId}/graph?${q}`);
      if (reqId !== seq.current) return;
      loading.current = false;
      if (!res.ok) return setError(res.error);
      const { rows: page, ...rest } = res.data;
      setMeta(rest);
      setRows((prev) => (offset === 0 ? page : [...prev, ...page]));
    },
    [projectId, repoId, branch],
  );

  useEffect(() => {
    setRows([]);
    setMeta(null);
    setActive(0);
    scroller.current?.scrollTo(0, 0);
    void load(0);
  }, [load]);

  const maxLanes = useMemo(() => rows.reduce((m, r) => Math.max(m, r.lanesIn.length, r.lanesOut.length, r.lane + 1), 1), [rows]);
  const graphWidth = Math.min(20 + maxLanes * LANE, 240);

  const first = Math.max(0, Math.floor(scrollTop / ROW) - 10);
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW) + 10);

  useEffect(() => {
    if (meta && rows.length < meta.total && last >= rows.length - 20) void load(rows.length);
  }, [last, rows.length, meta, load]);

  function choose(i: number) {
    const row = rows[i];
    if (!row) return;
    setActive(i);
    onSelect?.(row);
  }

  if (error) return <ErrorText error={error} />;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select aria-label={t("graph.allBranches")}  value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">{t("graph.allBranches")}</option>
          {meta?.branches.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </Select>
        {meta && <span className="text-xs text-muted-foreground tabular-nums">{meta.total}</span>}
      </div>
      {!meta ? (
        <Skeleton rows={8} />
      ) : rows.length === 0 ? (
        <EmptyState>{t("graph.noCommits")}</EmptyState>
      ) : (
        <div
          ref={scroller}
          role="listbox"
          aria-label={t("repo.graph")}
          tabIndex={0}
          aria-activedescendant={rows[active] ? `commit-${rows[active]!.sha}` : undefined}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const next = Math.max(0, Math.min(rows.length - 1, active + (e.key === "ArrowDown" ? 1 : -1)));
              setActive(next);
              const top = next * ROW;
              const el = scroller.current!;
              if (top < el.scrollTop) el.scrollTop = top;
              if (top + ROW > el.scrollTop + height) el.scrollTop = top + ROW - height;
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(active);
            }
          }}
          style={{ /* KIT-GAP: SG-DYNAMIC */ height }}
          className="group relative overflow-y-auto rounded-card border border-border bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <div style={{ /* KIT-GAP: SG-DYNAMIC */ height: rows.length * ROW }} className="relative">
            {rows.slice(first, last).map((row, i) => {
              const index = first + i;
              const selected = selectedSha === row.sha;
              return (
                <div
                  key={row.sha}
                  id={`commit-${row.sha}`}
                  role="option"
                  aria-selected={selected}
                  aria-label={`${row.message}，${row.author}，${row.refs.map((r) => r.name).join("、")}`}
                  onClick={() => choose(index)}
                  style={geo({ x: 0, y: index * ROW, h: ROW })}
                  className={`ui-geo right-0 flex cursor-pointer items-center gap-2 border-b border-border pr-3 text-sm ${
                    selected ? "bg-accent" : "hover:bg-accent/50"} ${index === active ? "group-focus-visible:ring-1 group-focus-visible:ring-inset group-focus-visible:ring-ring" : ""
                  }`}
                >
                  <RowGraph row={row} width={graphWidth} />
                  {row.refs.map((ref) => (
                    <span
                      key={`${ref.kind}${ref.name}`}
                      className={`shrink-0 rounded-md border px-2 font-mono text-xs ${
                        ref.kind === "tag" ? "border-border bg-muted text-muted-foreground" : "border-ring text-foreground"
                      }`}
                    >
                      {ref.name}
                    </span>
                  ))}
                  <span className="min-w-0 flex-1 truncate">{row.message}</span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{row.author}</span>
                  <span className="hidden w-20 shrink-0 text-right text-xs text-muted-foreground sm:inline">{formatRelative(row.committedAt)}</span>
                  <span className="w-16 shrink-0 text-right font-mono text-xs text-muted-foreground">{row.shortSha}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
