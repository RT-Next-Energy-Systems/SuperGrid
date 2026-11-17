// KiCanvas 預覽（CKT-1、CKT-2、CKT-4、ADR 0006）。KiCad 檔案由後端向 GitHub 取得並快取，瀏覽器不直連 GitHub。
// KiCanvas 沒有 npm 套件；script 位址可用 VITE_KICANVAS_SRC 改為自行託管的檔案。
import { G } from "../../components/app/glyphs";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ErrorText, Skeleton } from "../../components/app/ui";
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

interface CheckResult {
  kind: "drc" | "erc";
  passed: boolean;
  errors: number;
  warnings: number;
  url: string | null;
}

let scriptPromise: Promise<void> | null = null;
function loadKicanvas() {
  if (!scriptPromise) {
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
      s.onerror = () => reject(new Error("KiCanvas failed to load"));
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

// KiCanvas 只支援拉丁文字（Grid 的觀察，grid-kicad.md 第 3 節第 5 項）。
const NON_LATIN = /[^\u0000-ɏ -⁯←-⏿■-◿°±µΩ]/;

/** KiCanvas 嵌入：一組 KiCad 檔案（原理圖、PCB、單一符號或封裝）。元件庫預覽（PRJ-12）也用它。 */
export function KicanvasEmbed({ files, className = "h-[min(70dvh,640px)]", controls }: { files: { name: string; content: string }[]; className?: string; /** 省略時：多於一個檔案用完整控制。 */ controls?: "basic" | "full" }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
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
  }, [files.map((f) => `${f.name}:${f.content.length}`).join("|"), controls]);

  if (failed) return <ErrorText error={{ error: "network" }} />;
  return <div ref={host} className={`${className} w-full overflow-hidden rounded-md border border-border bg-card`} />;
}

function Viewer({ sources, view }: { sources: Source[]; view: "schematic" | "board" }) {
  const files = sources.filter((s) => s.type === view || s.type === "project");
  return <KicanvasEmbed files={files} controls={files.filter((f) => f.type !== "project").length > 1 ? "full" : "basic"} />;
}

function Checks({ results }: { results: CheckResult[] | null }) {
  if (!results) return null;
  if (results.length === 0) return <span className="text-xs text-muted-foreground">{t("kicad.noResults")}</span>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {(["erc", "drc"] as const).map((kind) => {
        const r = results.find((x) => x.kind === kind);
        if (!r) return null;
        const Icon = r.passed ? G.ok : G.fail;
        const body = (
          <span className={`inline-flex items-center gap-1 text-xs ${r.passed ? "text-ok" : "text-danger"}`}>
            <Icon size={16} strokeWidth={1.5} aria-hidden />
            {t(`kicad.${kind}`)} {r.passed ? t("kicad.passed") : t("kicad.failed")}
            <span className="text-muted-foreground">（{t("kicad.counts", { errors: r.errors, warnings: r.warnings })}）</span>
          </span>
        );
        return r.url ? (
          <a key={kind} href={r.url} target="_blank" rel="noreferrer" className="hover:underline">
            {body}
          </a>
        ) : (
          <span key={kind}>{body}</span>
        );
      })}
    </div>
  );
}

/** `toolbarSlot`：有的話，原理圖／PCB 切換、版本與檢查結果放進頁面頂列的這個位置（與檢視分頁同一列），否則顯示在預覽上方。 */
export function KicadPreview({ projectId, repoId, sha, toolbarSlot = null }: { projectId: string; repoId: string; sha: string | null; toolbarSlot?: HTMLElement | null }) {
  const [view, setView] = useState<"schematic" | "board">("schematic");
  const [data, setData] = useState<{ sha: string; sources: Source[]; truncated: boolean } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [checks, setChecks] = useState<CheckResult[] | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    setChecks(null);
    const q = sha ? `?sha=${sha}` : "";
    void api<{ sha: string; sources: Source[]; truncated: boolean }>("GET", `/projects/${projectId}/repos/${repoId}/kicad${q}`).then(async (res) => {
      if (!res.ok) return setError(res.error);
      setData(res.data);
      const c = await api<{ results: CheckResult[] }>("GET", `/projects/${projectId}/repos/${repoId}/checks/${res.data.sha}`);
      setChecks(c.ok ? c.data.results : []);
    });
  }, [projectId, repoId, sha]);

  const hasSchematic = data?.sources.some((s) => s.type === "schematic");
  const hasBoard = data?.sources.some((s) => s.type === "board");
  const nonLatin = data?.sources.some((s) => s.type !== "project" && NON_LATIN.test(s.content));

  const controls = (
    <>
      <Segmented
        label={t("repo.preview")}
        value={view}
        onChange={setView}
        options={[
          { value: "schematic", label: t("kicad.schematic") },
          { value: "board", label: t("kicad.board") },
        ]}
      />
      {data && <span className="font-mono text-xs text-muted-foreground">{data.sha.slice(0, 7)}</span>}
      <Checks results={checks} />
    </>
  );

  return (
    <div className="flex flex-col gap-2">
      {toolbarSlot ? createPortal(controls, toolbarSlot) : <div className="flex flex-wrap items-center gap-2">{controls}</div>}
      {error && <ErrorText error={error} />}
      {!data && !error && <Skeleton rows={1} height="h-[min(70dvh,640px)]" />}
      {data && (view === "schematic" ? hasSchematic : hasBoard) && <Viewer sources={data.sources} view={view} />}
      {data && !(view === "schematic" ? hasSchematic : hasBoard) && <p className="text-sm text-muted-foreground">{t("kicad.noFiles")}</p>}
      {data?.truncated && <p className="text-xs text-warn">{t("kicad.truncated")}</p>}
      {nonLatin && (
        <p className="inline-flex items-center gap-1 text-xs text-warn">
          <G.warning size={16} strokeWidth={1.5} aria-hidden />
          {t("kicad.unsupportedText")}
        </p>
      )}
    </div>
  );
}
