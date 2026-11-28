// 專案進度與健康度卡（OVR-8、OVR-9、OVR-10）：已釘選的專案排在最前面；每列兩行。
import { useState } from "react";
import { EmptyState } from "../../components/app/StateView";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { Pager, usePage } from "../../components/app/Pager";
import { Link, PROJECT_STATUS_TONE, StatusDot } from "../../components/app/ui";
import { type ApiError, api } from "../../lib/api";
import { errorMessage, t } from "../../i18n";
import { useDevice } from "../../lib/device";
import { formatDate, formatRelative } from "../../lib/format";
import { showToast } from "../../lib/toast";
import type { ProjectSummary } from "../project/types";
import { HealthDot, Panel, ViewAll } from "./shared";

function progressOf(p: ProjectSummary) {
  const parts = Object.values(p.progress).filter((x): x is { done: number; total: number } => Boolean(x));
  return { done: parts.reduce((n, x) => n + x.done, 0), total: parts.reduce((n, x) => n + x.total, 0) };
}

const CI_LABEL = { success: "overview.ci.success", failure: "overview.ci.failure", running: "overview.ci.running" } as const;
const CI_TONE = { success: "ok", failure: "danger", running: "progress" } as const;

function ProjectRow({ p, today, pinned, onTogglePin }: { p: ProjectSummary; today: string; pinned: boolean; onTogglePin: () => void }) {
  const { isPhone } = useDevice();
  const pr = progressOf(p);
  const pct = pr.total === 0 ? 0 : Math.round((pr.done / pr.total) * 100);
  const late = p.dueDate !== null && p.dueDate < today && p.status !== "done";
  const parts = (["general", "circuit", "code"] as const).filter((k) => p.progress[k]);
  return (
    <li className="flex items-start border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={onTogglePin}
        aria-pressed={pinned}
        aria-label={pinned ? t("overview.unpin", { name: p.name }) : t("overview.pin", { name: p.name })}
        className="flex min-h-12 w-11 shrink-0 items-center justify-center pt-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {pinned ? <G.favorite size={16} aria-hidden className="fill-current text-warn" /> : <G.favorite size={16} aria-hidden />}
      </button>
      <Link href={`/projects/${p.id}`} className="flex min-h-12 min-w-0 flex-1 flex-col justify-center gap-1 py-2.5 pr-4 transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
          <span className="shrink-0">{p.latestUpdate ? <HealthDot health={p.latestUpdate.health} /> : <StatusDot tone={PROJECT_STATUS_TONE[p.status]}>{t(`project.status.${p.status}`)}</StatusDot>}</span>
          {p.owner && (
            <span className="hidden shrink-0 @2xl:block" title={p.owner.name}>
              <Avatar name={p.owner.name} src={p.owner.avatarUrl} />
            </span>
          )}
        </span>
        {(p.latestUpdate || p.nextMilestone || !isPhone) && (
          <span className="truncate text-xs text-muted-foreground">
            {p.latestUpdate ? `${p.latestUpdate.summary}（${formatRelative(p.latestUpdate.createdAt)}）` : p.nextMilestone ? t("overview.nextMilestone", { title: p.nextMilestone.title, date: formatDate(p.nextMilestone.dueDate) }) : t("overview.noUpdate")}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden className="h-1.5 w-14 overflow-hidden rounded-full bg-border">
              <span className={`block h-full rounded-full ${late ? "bg-danger" : "bg-primary"}`} style={{ width: `${pct}%` }} />
            </span>
            <span className="hidden @lg:inline">{parts.map((k) => `${t(`tab.${k}`)} ${p.progress[k]!.done}/${p.progress[k]!.total}`).join("・")}</span>
            <span className="@lg:hidden">{pr.done}/{pr.total}</span>
          </span>
          {p.dueDate && <span className={`tabular-nums ${late ? "font-medium text-danger" : ""}`}>{formatDate(p.dueDate)}</span>}
          {p.overdueCount > 0 && <span className="rounded-sm bg-danger-soft px-1.5 py-0.5 text-2xs font-medium text-danger tabular-nums">{t("overview.projectOverdue", { n: p.overdueCount })}</span>}
          {p.ciStatus && (!isPhone || p.ciStatus !== "success") && <StatusDot tone={CI_TONE[p.ciStatus]}>{t(CI_LABEL[p.ciStatus])}</StatusDot>}
        </span>
      </Link>
    </li>
  );
}

export function ProjectsCard({ projects, today, reload }: { projects: ProjectSummary[]; today: string; reload: () => Promise<void> }) {
  // 釘選用樂觀更新：先翻轉畫面，失敗回滾。
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const isPinned = (p: ProjectSummary) => local[p.id] ?? p.pinned;
  // 進行中的專案，加上已釘選的（不論狀態）。
  const active = projects.filter((p) => !p.archivedAt && (p.status === "active" || isPinned(p)));
  const sorted = [...active].sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)));
  const pg = usePage(sorted.length, 20, "projPage");

  async function toggle(p: ProjectSummary) {
    const next = !isPinned(p);
    setLocal((prev) => ({ ...prev, [p.id]: next }));
    const res = await api(next ? "POST" : "DELETE", `/projects/${p.id}/pin`);
    if (!res.ok) {
      setLocal((prev) => ({ ...prev, [p.id]: !next }));
      return void showToast({ tone: "error", message: errorMessage(res.error as ApiError) });
    }
    await reload();
    setLocal((prev) => {
      const { [p.id]: _gone, ...rest } = prev;
      return rest;
    });
  }

  return (
    <Panel id="projects" title={t("overview.myProjects")} icon={<G.project size={16} aria-hidden />} count={active.length} action={<ViewAll href="/projects" />}>
      {sorted.length === 0 ? (
        <div className="px-4">
          <EmptyState>{t("overview.noProjects")}</EmptyState>
        </div>
      ) : (
        <ul>
          {sorted.slice(pg.from, pg.to).map((p) => (
            <ProjectRow key={p.id} p={p} today={today} pinned={isPinned(p)} onTogglePin={() => void toggle(p)} />
          ))}
        </ul>
      )}
      <div className="px-4">
        <Pager {...pg} total={sorted.length} />
      </div>
    </Panel>
  );
}
