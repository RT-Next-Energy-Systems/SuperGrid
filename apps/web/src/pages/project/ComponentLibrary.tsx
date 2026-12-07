// KiCad 元件庫的「元件」頁面（PRJ-12、ADR 0037、ADR 0039：符號與封裝由後端畫成 SVG）：左邊是元件清單（可搜尋），右邊預覽符號、封裝與 3D 模型。
// 它是特殊專案知識庫裡唯一的內建子頁面，其餘頁面與一般專案一致。
import { Input } from "@/components/ui/input";
import { Suspense, lazy, useMemo, useState } from "react";
import { ExpandPanel } from "../../components/app/ExpandPanel";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { G } from "../../components/app/glyphs";
import { Segmented } from "../../components/app/Segmented";
import { button } from "../../components/app/styles";
import { LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { navigate, useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { isDark, useTheme } from "../../lib/theme";
import { DrawingViewer } from "./DrawingViewer";
import type { ProjectDetail } from "./types";

const Model3D = lazy(() => import("./Model3D"));

interface Component {
  name: string;
  value: string;
  description: string;
  footprint: string;
  datasheet: string;
}

interface Part {
  name: string;
  sha: string;
  properties: Record<string, string>;
  units: number;
  footprint: { path: string; name: string } | null;
  model: { path: string; name: string; ext: string; size: number } | null;
}

type View = "symbol" | "footprint" | "model3d";

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** 資料手冊只接受 http(s) 連結，不執行元件庫裡可能出現的其他協定。 */
function safeUrl(url: string) {
  return /^https?:\/\//i.test(url) ? url : null;
}

function PartDetail({ projectId, name, onBack }: { projectId: string; name: string; onBack: (() => void) | null }) {
  const [view, setView] = useState<View>("symbol");
  const [unit, setUnit] = useState(1);
  useTheme(); // 主題切換時重新繪製（符號的配色依主題）
  const { state } = useApi<Part>(`/projects/${projectId}/kicad-library/part?name=${encodeURIComponent(name)}`);
  const base = `/api/projects/${projectId}/kicad-library`;
  const q = `name=${encodeURIComponent(name)}`;

  if (state.status === "loading") return <Skeleton rows={1} height="h-[min(70dvh,640px)]" />;
  if (state.status === "error") return <LoadError error={state.error} httpStatus={state.httpStatus} />;
  const part = state.data;
  const datasheet = safeUrl(part.properties.Datasheet ?? "");
  // 這個元件沒有封裝或模型時，停在符號。
  const current: View = (view === "footprint" && !part.footprint) || (view === "model3d" && !part.model) ? "symbol" : view;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {onBack && (
          <button type="button" className={button.sm.ghost} onClick={onBack}>
            <G.chevronLeft size={16} strokeWidth={1.5} aria-hidden />
            {t("kicad.components")}
          </button>
        )}
        {/* 窄螢幕：名稱獨佔一列放最上面，返回與切換在下一列，名稱才不會被擠成「…」。 */}
        <h2 className="order-first min-w-0 basis-full truncate text-lg font-semibold md:order-none md:flex-1 md:basis-auto">{part.name}</h2>
        <Segmented
          label={t("kicad.view")}
          value={current}
          onChange={setView}
          options={[
            { value: "symbol", label: t("kicad.view.symbol") },
            { value: "footprint", label: t("kicad.view.footprint") },
            { value: "model3d", label: t("kicad.view.model3d") },
          ]}
        />
      </div>

      {current === "symbol" && (
        <>
          {part.units > 1 && (
            <Select size="sm" className="w-auto self-start" aria-label={t("kicad.unit")} value={unit} onChange={(e) => setUnit(Number(e.target.value))}>
              {Array.from({ length: part.units }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {t("kicad.unitN", { n: i + 1 })}
                </option>
              ))}
            </Select>
          )}
          {/* sha 讓同一版本的圖片可以快取、換版本時重新取得。 */}
          <DrawingViewer
            src={`${base}/symbol.svg?${q}&unit=${unit}&theme=${isDark() ? "dark" : "light"}&v=${part.sha}`}
            alt={part.name}
            download={{ href: `${base}/source?${q}&kind=symbol`, label: t("kicad.downloadSymbol") }}
          />
        </>
      )}
      {current === "footprint" && part.footprint && (
        <DrawingViewer src={`${base}/footprint.svg?${q}&v=${part.sha}`} alt={part.footprint.name} dark download={{ href: `${base}/source?${q}&kind=footprint`, label: t("kicad.downloadFootprint") }} />
      )}
      {current === "model3d" && part.model && (
        <>
          {part.model.size > 5 * 1024 * 1024 && <p className="text-xs text-muted-foreground">{t("kicad.model3dBig", { size: mb(part.model.size) })}</p>}
          <ExpandPanel title={part.model.name}>
            {(expanded) => (
              <Suspense fallback={<Skeleton rows={1} height="h-[min(70dvh,640px)]" />}>
                <Model3D key={part.model!.path} fill={expanded} url={`/api/projects/${projectId}/kicad-library/model?path=${encodeURIComponent(part.model!.path)}`} ext={part.model!.ext} />
              </Suspense>
            )}
          </ExpandPanel>
        </>
      )}
      {!part.footprint && <p className="text-xs text-muted-foreground">{t("kicad.noFootprint")}</p>}
      {part.footprint && !part.model && <p className="text-xs text-muted-foreground">{t("kicad.noModel")}</p>}

      <dl className="grid max-w-reading grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {part.properties.Description && (
          <>
            <dt className="text-muted-foreground">{t("kicad.description")}</dt>
            <dd className="min-w-0 break-words">{part.properties.Description}</dd>
          </>
        )}
        {part.properties.Value && (
          <>
            <dt className="text-muted-foreground">{t("kicad.value")}</dt>
            <dd className="min-w-0 break-words">{part.properties.Value}</dd>
          </>
        )}
        {part.properties.Footprint && (
          <>
            <dt className="text-muted-foreground">{t("kicad.footprint")}</dt>
            <dd className="min-w-0 break-words font-mono text-xs">{part.properties.Footprint}</dd>
          </>
        )}
        {part.model && (
          <>
            <dt className="text-muted-foreground">{t("kicad.model")}</dt>
            <dd className="min-w-0 break-words font-mono text-xs">{part.model.name}</dd>
          </>
        )}
        {datasheet && (
          <>
            <dt className="text-muted-foreground">{t("kicad.datasheet")}</dt>
            <dd className="min-w-0 break-all">
              <a href={datasheet} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:underline">
                {datasheet}
                <G.external size={14} strokeWidth={1.5} aria-hidden />
              </a>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

export function ComponentLibrary({ project }: { project: ProjectDetail }) {
  const { state, reload } = useApi<{ sha: string; components: Component[] }>(`/projects/${project.id}/kicad-library`);
  const [query, setQuery] = useState("");
  const { isDesktop, isTabletLandscape } = useDevice();
  const splitPane = isDesktop || isTabletLandscape;
  const search = useSearch();
  const selected = search.get("part");

  const list = useMemo(() => {
    if (state.status !== "ready") return [];
    const q = query.trim().toLowerCase();
    return q ? state.data.components.filter((c) => `${c.name} ${c.value} ${c.description} ${c.footprint}`.toLowerCase().includes(q)) : state.data.components;
  }, [state, query]);

  // 選中的元件放網址（?part=），可以分享連結，上一頁也回得去。
  const open = (name: string | null) => {
    const next = new URLSearchParams(window.location.search);
    if (name) next.set("part", name);
    else next.delete("part");
    navigate(`${window.location.pathname}?${next.toString()}`);
  };

  if (state.status === "loading") return <Skeleton rows={8} height="h-9" />;
  if (state.status === "error") {
    return (
      <div className="flex flex-col items-start gap-2">
        <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />
        <button type="button" className={button.secondary} onClick={() => void reload()}>
          <G.sync size={16} aria-hidden />
          {t("kicad.refresh")}
        </button>
      </div>
    );
  }
  if (state.data.components.length === 0) return <EmptyState>{t("kicad.empty")}</EmptyState>;

  const listPane = (
    <div className="flex min-w-0 flex-col gap-2">
      <Input type="search" placeholder={t("kicad.search")} aria-label={t("kicad.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
      <p className="text-xs text-muted-foreground">{t("kicad.count", { count: list.length })}</p>
      {list.length === 0 ? (
        <EmptyState compact>{t("kb.noMatch")}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {list.map((c) => (
            <li key={c.name}>
              <button
                type="button"
                aria-current={c.name === selected ? "true" : undefined}
                onClick={() => open(c.name)}
                className={`flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors duration-120 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${c.name === selected ? "on-selected nav-active" : "hover:bg-accent"}`}
              >
                <G.component size={16} strokeWidth={1.5} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  {c.description && <span className="block truncate text-xs text-muted-foreground">{c.description}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  // 手機與平板直式：先清單，點了才進詳情（有返回鈕）；電腦與平板橫式：List-Detail 左右並排（display-modes.md M15）。
  if (!splitPane) return selected ? <PartDetail key={selected} projectId={project.id} name={selected} onBack={() => open(null)} /> : listPane;
  return (
    <div className="grid grid-cols-[280px_minmax(0,1fr)] gap-6">
      {listPane}
      {selected ? <PartDetail key={selected} projectId={project.id} name={selected} onBack={null} /> : <p className="py-6 text-sm text-muted-foreground">{t("kicad.choose")}</p>}
    </div>
  );
}
