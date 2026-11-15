// 電路與程式分頁（CKT、COD、GIT、TSK-3）。同類別多個 repo 時才顯示切換器（PRJ-9）。
import { useIndicator } from "../../components/app/useIndicator";
import { EmptyState } from "../../components/app/StateView";
import { Select } from "../../components/app/Select";
import { G } from "../../components/app/glyphs";
import { useState } from "react";
import { PageBar } from "../../components/app/PageBar";
import { button } from "../../components/app/styles";
import { Badge, ErrorText, Link, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatFullDate, formatRelative } from "../../lib/format";
import { navigate, useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { GitGraph } from "./GitGraph";
import { KicadPreview } from "./KicadPreview";
import type { ProjectDetail } from "./types";
import { WorkItemsPanel } from "./WorkItems";

type View = "issues" | "preview" | "graph" | "pulls" | "ci" | "releases";

function CiIcon({ status, conclusion }: { status: string; conclusion: string | null }) {
  if (status !== "completed") return <G.idle size={16} strokeWidth={1.5} className="text-muted-foreground" aria-label={t("pr.ciRunning")} />;
  if (conclusion === "success") return <G.ok size={16} strokeWidth={1.5} className="text-ok" aria-label={t("pr.ciPassed")} />;
  return <G.fail size={16} strokeWidth={1.5} className="text-danger" aria-label={t("pr.ciFailed")} />;
}

interface Pull {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  isDraft: boolean;
  authorLogin: string | null;
  reviewers: string[];
  url: string;
  githubUpdatedAt: string;
  ci: { status: string; conclusion: string | null; url: string } | null;
}

function Pulls({ base }: { base: string }) {
  const [all, setAll] = useState(false);
  const { state } = useApi<{ pulls: Pull[] }>(`${base}/pulls${all ? "?state=all" : ""}`);
  return (
    <div className="flex flex-col gap-2">
      <label className="flex h-8 items-center gap-2 text-sm text-muted-foreground">
        <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={(e) => setAll(e.target.checked)} />
        {t("pr.showAll")}
      </label>
      {state.status === "loading" && <Skeleton rows={5} height="h-12" />}
      {state.status === "error" && <LoadError error={state.error} />}
      {state.status === "ready" && state.data.pulls.length > 0 && (
        <ul className="rounded-md border border-border bg-card">
          {state.data.pulls.map((pr) => (
            <li key={pr.number} className="border-b border-border last:border-b-0">
              <a href={pr.url} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                {pr.ci ? <CiIcon status={pr.ci.status} conclusion={pr.ci.conclusion} /> : <span className="w-4" />}
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{pr.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    <span className="font-mono">#{pr.number}</span> {pr.authorLogin}
                    {pr.reviewers.length > 0 && ` · ${t("pr.reviewers")} ${pr.reviewers.join("、")}`}
                  </span>
                </div>
                {pr.isDraft && <Badge>{t("pr.draft")}</Badge>}
                <Badge tone={pr.state === "merged" ? "ok" : "idle"}>{t(`pr.state.${pr.state}`)}</Badge>
                <span className="hidden w-20 text-right text-xs text-muted-foreground sm:inline">{formatRelative(pr.githubUpdatedAt)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Run {
  runId: number;
  workflowName: string;
  headSha: string;
  branch: string | null;
  status: string;
  conclusion: string | null;
  failedJobs: { name: string; url: string }[];
  url: string;
  startedAt: string | null;
}

function Ci({ base }: { base: string }) {
  const { state } = useApi<{ latest: Run | null; runs: Run[] }>(`${base}/ci`);
  if (state.status === "loading") return <Skeleton rows={5} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  const { latest, runs } = state.data;
  if (!latest) return <EmptyState>{t("ci.none")}</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2 rounded-md border border-border bg-card p-4">
        <h3 className="text-base font-medium">{t("ci.latest")}</h3>
        <a href={latest.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm hover:underline">
          <CiIcon status={latest.status} conclusion={latest.conclusion} />
          {latest.workflowName}
          <span className="font-mono text-xs text-muted-foreground">
            {latest.branch} {latest.headSha.slice(0, 7)}
          </span>
        </a>
        {latest.failedJobs.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("ci.failedJobs")}</span>
            {latest.failedJobs.map((j) => (
              <a key={j.url} href={j.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-danger hover:underline">
                <G.fail size={16} strokeWidth={1.5} aria-hidden />
                {j.name}
              </a>
            ))}
          </div>
        )}
      </section>
      <ul className="rounded-md border border-border bg-card">
        {runs.map((r) => (
          <li key={r.runId} className="border-b border-border last:border-b-0">
            <a href={r.url} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-3 px-4 hover:bg-muted">
              <CiIcon status={r.status} conclusion={r.conclusion} />
              <span className="min-w-0 flex-1 truncate text-sm">{r.workflowName}</span>
              <span className="font-mono text-xs text-muted-foreground">{r.branch}</span>
              <span className="w-20 text-right text-xs text-muted-foreground">{formatRelative(r.startedAt)}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Releases({ base }: { base: string }) {
  const { state } = useApi<{ releases: { tag: string; name: string | null; publishedAt: string | null; url: string }[]; tags: { name: string; sha: string }[] }>(
    `${base}/releases`,
  );
  if (state.status === "loading") return <Skeleton rows={5} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ul className="rounded-md border border-border bg-card">
        {state.data.releases.map((r) => (
          <li key={r.tag} className="border-b border-border last:border-b-0">
            <a href={r.url} target="_blank" rel="noreferrer" className="flex h-12 items-center gap-3 px-4 hover:bg-muted">
              <span className="font-mono text-sm">{r.tag}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{r.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{formatFullDate(r.publishedAt)}</span>
              <G.external size={16} strokeWidth={1.5} aria-hidden className="text-muted-foreground" />
            </a>
          </li>
        ))}
      </ul>
      <section className="flex flex-col gap-2">
        <h3 className="text-base font-medium">{t("release.tags")}</h3>
        <ul className="rounded-md border border-border bg-card">
          {state.data.tags.map((tag) => (
            <li key={tag.name} className="flex h-9 items-center gap-3 border-b border-border px-4 last:border-b-0">
              <span className="font-mono text-sm">{tag.name}</span>
              <span className="ml-auto font-mono text-xs text-muted-foreground">{tag.sha.slice(0, 7)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function RepoTab({ project, category, onChanged }: { project: ProjectDetail; category: "circuit" | "code"; onChanged: () => void }) {
  const search = useSearch();
  const repos = project.repos.filter((r) => r.category === category);
  const repo = repos.find((r) => r.id === search.get("repo")) ?? repos[0];
  const views: View[] = category === "circuit" ? ["preview", "issues", "graph"] : ["issues", "graph", "pulls", "ci", "releases"];
  const view = (views.includes(search.get("view") as View) ? search.get("view") : search.get("item") ? "issues" : views[0]) as View;
  const { ref: viewTabsRef, indicator: viewIndicator } = useIndicator(view, { className: "rounded-md bg-accent" });
  const [sha, setSha] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [previewSlot, setPreviewSlot] = useState<HTMLElement | null>(null);
  const [syncError, setSyncError] = useState<ApiError | null>(null);

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "item") next.delete("item");
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  if (!repo) {
    return project.access.canManage ? (
      <div className="flex flex-col items-start gap-2">
        <Link href={`/projects/${project.id}/settings#repos`} className={button.secondary}>
          {t("repo.none")}
        </Link>
      </div>
    ) : (
      <EmptyState>{t("repo.noneHint")}</EmptyState>
    );
  }

  const base = `/projects/${project.id}/repos/${repo.id}`;

  return (
    <div className="flex flex-col gap-3">
      <PageBar bare secondary>
        <div ref={viewTabsRef} role="tablist" className="no-scrollbar relative flex min-w-0 gap-1 overflow-x-auto">
          {viewIndicator}
          {views.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              data-active={view === v}
              onClick={() => setParam("view", v)}
              className={`relative inline-flex h-7 shrink-0 items-center rounded-md px-3 text-sm transition-colors duration-(--sg-dur-slide) ease-out focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${
                view === v ? "font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              }`}
            >
              {t(`repo.${v === "preview" ? "preview" : v}`)}
            </button>
          ))}
        </div>
        <div ref={setPreviewSlot} className="flex min-w-0 items-center gap-2" />
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {repos.length > 1 && (
            <Select aria-label={t("repo.switch")} size="sm" value={repo.id} onChange={(e) => setParam("repo", e.target.value)}>
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.displayName}
                </option>
              ))}
            </Select>
          )}
          <a href={repo.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-xs text-muted-foreground hover:underline">
            {repo.owner}/{repo.name}
            <G.external size={14} strokeWidth={1.5} aria-hidden />
          </a>
          {!repo.linked && <Badge tone="warn">{t("repo.unlinked")}</Badge>}
          {repo.lastSyncedAt && <span className="hidden whitespace-nowrap text-xs text-muted-foreground lg:inline">{t("repo.lastSynced", { time: formatRelative(repo.lastSyncedAt) })}</span>}
          {project.access.canManage && (
            <button
              type="button"
              className={button.sm.ghost}
              disabled={syncing}
              onClick={async () => {
                setSyncing(true);
                setSyncError(null);
                const res = await api("POST", `${base}/sync`);
                setSyncing(false);
                if (!res.ok) setSyncError(res.error);
                else onChanged();
              }}
            >
              <G.sync size={14} strokeWidth={1.5} aria-hidden className={syncing ? "motion-safe:animate-spin" : ""} />
              {t("repo.sync")}
            </button>
          )}
        </div>
      </PageBar>
      <ErrorText error={syncError} />
      {view === "issues" && <WorkItemsPanel project={project} tab={category} repos={repos} />}
      {view === "preview" && (
        <div className="flex flex-col gap-4">
          {sha && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {t("graph.viewing", { sha: sha.slice(0, 7) })}
              <button type="button" className={button.ghost} onClick={() => setSha(null)}>
                {t("graph.latest")}
              </button>
            </div>
          )}
          <KicadPreview projectId={project.id} repoId={repo.id} sha={sha} toolbarSlot={previewSlot} />
          <GitGraph projectId={project.id} repoId={repo.id} selectedSha={sha} onSelect={(row) => setSha(row.sha)} height={360} />
        </div>
      )}
      {view === "graph" && <GitGraph projectId={project.id} repoId={repo.id} height={600} />}
      {view === "pulls" && <Pulls base={base} />}
      {view === "ci" && <Ci base={base} />}
      {view === "releases" && <Releases base={base} />}
    </div>
  );
}
