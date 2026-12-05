// KiCanvas 預覽與 ERC／DRC 報告（CKT-1、CKT-2、CKT-4、ADR 0006）。KiCad 檔案由後端向 GitHub 取得並快取，瀏覽器不直連 GitHub。
// KiCanvas 沒有 npm 套件；script 位址可用 VITE_KICANVAS_SRC 改為自行託管的檔案。
import { G } from "../../components/app/glyphs";
import { useEffect, useRef, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import { ExpandPanel } from "../../components/app/ExpandPanel";
import { ErrorText, Skeleton } from "../../components/app/ui";
import { EmptyState } from "../../components/app/StateView";
import { Segmented } from "../../components/app/Segmented";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { isDark } from "../../lib/theme";

const KICANVAS_SRC = (import.meta.env.VITE_KICANVAS_SRC as string | undefined) ?? "https://kicanvas.org/kicanvas/kicanvas.js";

interface Source {
  type: "schematic" | "board" | "project";
  name: string;
  content: string;
}

interface ReportLocation {
  x: number | null;
  y: number | null;
  text: string;
}

interface ReportItem {
  rule: string;
  title: string;
  severity: "error" | "warning" | "info";
  section: string | null;
  locations: ReportLocation[];
}

/** ERC／DRC 報告（.rpt，由後端解析，CKT-4）。 */
interface Report {
  kind: "erc" | "drc";
  name: string;
  createdAt: string | null;
  errors: number;
  warnings: number;
  items: ReportItem[];
  truncated: boolean;
}

type View = "schematic" | "board" | "erc" | "drc";

let scriptPromise: Promise<void> | null = null;

/**
 * KiCanvas 在載入途中被移出畫面（快速切分頁）時，它的繪圖迴圈會讀到已釋放的 canvas，丟出
 * 「reading 'setTransform'」這類未捕捉錯誤。只吞掉「KiCanvas 腳本丟的、而且頁面上已經沒有 KiCanvas」的錯誤；
 * 有預覽在畫面上時的錯誤照常出現。shortcut: 依賴錯誤的 filename，KiCanvas 上游修好後可以拿掉。
 */
export function isKicanvasTeardownError(filename: string | undefined, src: string, embedsOnPage: number) {
  return Boolean(filename) && filename!.split("?")[0] === src.split("?")[0] && embedsOnPage === 0;
}

function loadKicanvas() {
  if (!scriptPromise) {
    window.addEventListener("error", (e) => {
      if (isKicanvasTeardownError(e.filename, new URL(KICANVAS_SRC, window.location.href).href, document.querySelectorAll("kicanvas-embed").length)) e.preventDefault();
    });
    scriptPromise = new Promise((resolve, reject) => {
      // Grid 的觀察：theme 屬性無效，需在載入前寫入偏好（docs/references/grid-kicad.md 第 3 節第 6 項）。
      try {
        const dark = isDark();
        localStorage.setItem("kc:prefs:theme", JSON.stringify(dark ? "kicad" : "witchhazel"));
      } catch {
        /* 無痕模式 */
      }
      const s = document.createElement("script");
      s.type = "module";
      s.src = KICANVAS_SRC;
      s.onload = () => resolve();
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error("KiCanvas failed to load"));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

// KiCanvas 只支援拉丁文字（Grid 的觀察，grid-kicad.md 第 3 節第 5 項）。
const NON_LATIN = /[^\u0000-ɏ -⁯←-⏿■-◿°±µΩ]/;

/** KiCanvas 嵌入：一組 KiCad 檔案（原理圖、PCB、單一符號或封裝）。元件庫預覽（PRJ-12）也用它。 */
export function KicanvasEmbed({ files, className = "h-[min(70dvh,640px)]", controls, title }: { files: { name: string; content: string }[]; className?: string; /** 省略時：多於一個檔案用完整控制。 */ controls?: "basic" | "full"; /** 全螢幕展開後頂列顯示的名稱；省略時用檔名。 */ title?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  // 內容一變就重新載入（只比長度會漏掉同長度的修改，例如改一個數值）。
  const filesKey = useMemo(() => files.map((f) => `${f.name}:${contentHash(f.content)}`).join("|"), [files]);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    loadKicanvas()
      .then(() => {
        if (cancelled || !host.current) return;
        host.current.replaceChildren();
        const embed = document.createElement("kicanvas-embed");
        embed.setAttribute("controls", controls ?? (files.length > 1 ? "full" : "basic"));
        embed.style.width = "100%";
        embed.style.height = "100%";
        for (const file of files) {
          const src = document.createElement("kicanvas-source");
          src.setAttribute("name", file.name.split("/").pop() ?? file.name);
          // 以 textContent 寫入，不經過 HTML 解析。
          src.textContent = file.content;
          embed.appendChild(src);
        }
        host.current.appendChild(embed);
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [filesKey, controls]);

  if (failed) return <ErrorText error={{ error: "network" }} />;
  // 展開、收合只換容器的 class，host 元素不變，KiCanvas 不會重新載入檔案。
  const label = title ?? files.map((f) => f.name.split("/").pop() ?? f.name).join("、");
  return <ExpandPanel title={label}>{(expanded) => <div ref={host} className={`${expanded ? "h-full" : className} w-full overflow-hidden rounded-card border border-border bg-card`} />}</ExpandPanel>;
}

function Viewer({ sources, view, sha }: { sources: Source[]; view: "schematic" | "board"; sha: string }) {
  const files = sources.filter((s) => s.type === view || s.type === "project");
  const names = files.filter((f) => f.type !== "project").map((f) => f.name.split("/").pop() ?? f.name);
  return <KicanvasEmbed files={files} controls={files.filter((f) => f.type !== "project").length > 1 ? "full" : "basic"} title={`${names.join("、")} · ${sha.slice(0, 7)}`} />;
}

function ReportView({ kind, report }: { kind: "erc" | "drc"; report: Report | undefined }) {
  const [filter, setFilter] = useState<"all" | "error" | "warning">("all");
  if (!report) {
    return <EmptyState>{t("kicad.noReport", { kind: t(`kicad.${kind}`), file: `${kind.toUpperCase()}.rpt` })}</EmptyState>;
  }
  const shown = report.items.filter((i) => filter === "all" || i.severity === filter);
  const groups = new Map<string, ReportItem[]>();
  for (const item of shown) {
    const key = item.section ?? "";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const time = report.createdAt ? report.createdAt.replace("T", " ").slice(0, 16) : "";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Segmented
          label={t("kicad.reportFilter")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("kicad.reportAll") },
            { value: "error", label: `${t("kicad.reportErrors")} ${report.errors}` },
            { value: "warning", label: `${t("kicad.reportWarnings")} ${report.warnings}` },
          ]}
        />
        <span className="font-mono text-xs text-muted-foreground">{time ? t("kicad.reportFile", { name: report.name, time }) : report.name}</span>
      </div>
      {report.items.length === 0 && <EmptyState>{t("kicad.reportClean")}</EmptyState>}
      {report.items.length > 0 && shown.length === 0 && <EmptyState>{t("kicad.reportNone")}</EmptyState>}
      {[...groups].map(([section, items]) => (
        <section key={section} className="flex flex-col gap-1">
          {section && <h3 className="text-xs font-medium text-muted-foreground">{section}</h3>}
          <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-card">
            {items.map((item, i) => {
              const Icon = item.severity === "error" ? G.fail : G.warning;
              return (
                <li key={i} className="flex gap-2 px-3 py-2">
                  <Icon size={16} strokeWidth={1.5} aria-hidden className={`mt-0.5 shrink-0 ${item.severity === "error" ? "text-danger" : "text-warn"}`} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-sm">
                      {item.title} <span className="font-mono text-xs text-muted-foreground">{item.rule}</span>
                    </p>
                    {item.locations.map((l, j) => (
                      <p key={j} className="break-words font-mono text-xs text-muted-foreground">
                        {l.x !== null && l.y !== null ? `(${l.x}, ${l.y}) ` : ""}
                        {l.text}
                      </p>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {report.truncated && <p className="text-xs text-warn">{t("kicad.reportTruncated")}</p>}
    </div>
  );
}

/** `toolbarSlot`：有的話，原理圖／PCB／ERC／DRC 切換與版本放進頁面頂列的這個位置（與檢視分頁同一列），否則顯示在預覽上方。 */
export function KicadPreview({ projectId, repoId, sha, toolbarSlot = null }: { projectId: string; repoId: string; sha: string | null; toolbarSlot?: HTMLElement | null }) {
  const [view, setView] = useState<View>("schematic");
  const [data, setData] = useState<{ sha: string; sources: Source[]; truncated: boolean; reports: Report[] } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    const q = sha ? `?sha=${sha}` : "";
    void api<{ sha: string; sources: Source[]; truncated: boolean; reports: Report[] }>("GET", `/projects/${projectId}/repos/${repoId}/kicad${q}`).then((res) => {
      if (cancelled) return;
      if (!res.ok) return setError(res.error);
      setData(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, repoId, sha]);

  const hasSchematic = data?.sources.some((s) => s.type === "schematic");
  const hasBoard = data?.sources.some((s) => s.type === "board");
  const nonLatin = data?.sources.some((s) => s.type !== "project" && NON_LATIN.test(s.content));
  const report = (kind: "erc" | "drc") => data?.reports.find((r) => r.kind === kind);
  const isReport = view === "erc" || view === "drc";
  const count = (kind: "erc" | "drc") => {
    const r = report(kind);
    return r && r.errors > 0 ? ` ${r.errors}` : "";
  };

  const controls = (
    <>
      <Segmented
        label={t("repo.preview")}
        value={view}
        onChange={setView}
        options={[
          { value: "schematic", label: t("kicad.schematic") },
          { value: "board", label: t("kicad.board") },
          { value: "erc", label: `${t("kicad.erc")}${count("erc")}` },
          { value: "drc", label: `${t("kicad.drc")}${count("drc")}` },
        ]}
      />
      {data && <span className="font-mono text-xs text-muted-foreground">{data.sha.slice(0, 7)}</span>}
    </>
  );

  return (
    <div className="flex flex-col gap-2">
      {toolbarSlot ? createPortal(controls, toolbarSlot) : <div className="flex flex-wrap items-center gap-2">{controls}</div>}
      {error && <ErrorText error={error} />}
      {!data && !error && <Skeleton rows={1} height="h-[min(70dvh,640px)]" />}
      {data && isReport && <ReportView kind={view} report={report(view)} />}
      {data && !isReport && (view === "schematic" ? hasSchematic : hasBoard) && <Viewer sources={data.sources} view={view} sha={data.sha} />}
      {data && !isReport && !(view === "schematic" ? hasSchematic : hasBoard) && <p className="text-sm text-muted-foreground">{t("kicad.noFiles")}</p>}
      {data?.truncated && <p className="text-xs text-warn">{t("kicad.truncated")}</p>}
      {nonLatin && !isReport && (
        <p className="inline-flex items-center gap-1 text-xs text-warn">
          <G.warning size={16} strokeWidth={1.5} aria-hidden />
          {t("kicad.unsupportedText")}
        </p>
      )}
    </div>
  );
}

/** 32 位元 FNV-1a：只用來判斷內容有沒有變，不是安全用途。 */
function contentHash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
