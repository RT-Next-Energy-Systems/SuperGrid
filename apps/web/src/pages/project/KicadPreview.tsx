// KiCanvas 預覽（CKT-1、CKT-2、CKT-4、ADR 0006）。KiCad 檔案由後端向 GitHub 取得並快取，瀏覽器不直連 GitHub。
// KiCanvas 沒有 npm 套件；script 位址可用 VITE_KICANVAS_SRC 改為自行託管的檔案。
import { AlertTriangle, CircleCheck, CircleX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { button } from "../../components/app/styles";
import { ErrorText, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";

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
        const dark = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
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

function Viewer({ sources, view }: { sources: Source[]; view: "schematic" | "board" }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const files = sources.filter((s) => s.type === view || s.type === "project");

  useEffect(() => {
    let cancelled = false;
    loadKicanvas()
      .then(() => {
        if (cancelled || !host.current) return;
        host.current.replaceChildren();
        const embed = document.createElement("kicanvas-embed");
        embed.setAttribute("controls", files.filter((f) => f.type !== "project").length > 1 ? "full" : "basic");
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
  }, [files.map((f) => `${f.name}:${f.content.length}`).join("|"), view]);

  if (failed) return <ErrorText error={{ error: "network" }} />;
  return <div ref={host} className="h-[520px] w-full overflow-hidden rounded-card border border-border bg-surface" />;
}

function Checks({ results }: { results: CheckResult[] | null }) {
  if (!results) return null;
  if (results.length === 0) return <span className="text-small text-secondary">{t("kicad.noResults")}</span>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {(["erc", "drc"] as const).map((kind) => {
        const r = results.find((x) => x.kind === kind);
        if (!r) return null;
        const Icon = r.passed ? CircleCheck : CircleX;
        const body = (
          <span className={`inline-flex items-center gap-1 text-small ${r.passed ? "text-ok" : "text-danger"}`}>
            <Icon size={16} strokeWidth={1.5} aria-hidden />
            {t(`kicad.${kind}`)} {r.passed ? t("kicad.passed") : t("kicad.failed")}
            <span className="text-secondary">（{t("kicad.counts", { errors: r.errors, warnings: r.warnings })}）</span>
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

export function KicadPreview({ projectId, repoId, sha }: { projectId: string; repoId: string; sha: string | null }) {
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

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1">
          {(["schematic", "board"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`${button.ghost} ${view === v ? "bg-subtle font-medium text-primary" : ""}`}
            >
              {t(`kicad.${v}`)}
            </button>
          ))}
        </div>
        {data && <span className="font-mono text-small text-secondary">{data.sha.slice(0, 7)}</span>}
        <span className="ml-auto">
          <Checks results={checks} />
        </span>
      </div>
      {error && <ErrorText error={error} />}
      {!data && !error && <Skeleton rows={1} height="h-[520px]" />}
      {data && (view === "schematic" ? hasSchematic : hasBoard) && <Viewer sources={data.sources} view={view} />}
      {data && !(view === "schematic" ? hasSchematic : hasBoard) && <p className="text-base text-secondary">{t("kicad.noFiles")}</p>}
      {data?.truncated && <p className="text-small text-warn">{t("kicad.truncated")}</p>}
      {nonLatin && (
        <p className="inline-flex items-center gap-1 text-small text-warn">
          <AlertTriangle size={16} strokeWidth={1.5} aria-hidden />
          {t("kicad.unsupportedText")}
        </p>
      )}
    </div>
  );
}
