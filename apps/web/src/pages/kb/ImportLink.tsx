// 知識庫的「匯入」與「連結」（KB-54、KB-55、ADR 0036）：兩個抽屜，由頁面樹的「＋」選單開啟。
// 匯入：本機 .md 檔，或專案 repo 裡的 .md；連結：把其他知識庫的頁面連進來（雙向同步或不同步）。
import { geo } from "@kit/UI";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "../../components/app/StateView";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { PageIcon, type PageNode, type TreeSpace } from "../../components/app/PageTree";
import { button } from "../../components/app/styles";
import { G } from "../../components/app/glyphs";
import { Drawer, DrawerFooter, ErrorText, LoadError, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { showToast } from "../../lib/toast";
import { notifyTreeChanged } from "../../lib/tree-events";
import { navigate } from "../../lib/router";
import { useApi } from "../../lib/use-api";

const MAX_FILES = 30;
/** 與 API 的 MAX_REPO_IMPORT_FILES 相同：repo 檔案分批送。 */
const REPO_BATCH = 50;
const MAX_BYTES = 1024 * 1024;

// ---------- 匯入 ----------

interface RepoFiles {
  id: string;
  name: string;
  sha: string | null;
  files: { path: string; size: number }[];
  truncated: boolean;
  error: string | null;
}

export function ImportDrawer({ spaceId, spaceKind, parentId, hrefFor, onClose, initialSource = "local" }: { spaceId: string; spaceKind: TreeSpace["kind"]; parentId: string | null; hrefFor: (id: string) => string; onClose: () => void; initialSource?: "local" | "repo" }) {
  const [source, setSource] = useState<"local" | "repo">(initialSource);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<{ name: string; content: string }[]>([]);
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const repos = useApi<{ repos: RepoFiles[] }>(source === "repo" && spaceKind === "project" ? `/kb/spaces/${spaceId}/repo-markdown` : null);

  const repoCount = Object.values(picked).reduce((n, s) => n + s.size, 0);
  const count = source === "local" ? local.length : repoCount;

  async function readFiles(list: FileList | null) {
    if (!list) return;
    const next: { name: string; content: string }[] = [...local];
    for (const file of [...list].slice(0, MAX_FILES - next.length)) {
      if (file.size > MAX_BYTES) {
        showToast({ message: t("kb.import.tooBig", { name: file.name }), tone: "error" });
        continue;
      }
      next.push({ name: file.name, content: await file.text() });
    }
    setLocal(next);
  }

  async function run() {
    setBusy(true);
    setError(null);
    const created: { id: string }[] = [];
    let failed: ApiError | null = null;
    if (source === "local") {
      const res = await api<{ pages: { id: string }[] }>("POST", `/kb/spaces/${spaceId}/import`, { parentId, files: local });
      if (res.ok) created.push(...res.data.pages);
      else failed = res.error;
    } else {
      // 可跨多個 repo 全選：每個 repo 的檔案切成批次，依序匯入；中途失敗就停，已建立的頁面保留。
      outer: for (const [repoId, set] of Object.entries(picked)) {
        const paths = [...set];
        for (let i = 0; i < paths.length; i += REPO_BATCH) {
          const res = await api<{ pages: { id: string }[] }>("POST", `/kb/spaces/${spaceId}/import-repo`, { parentId, repoId, paths: paths.slice(i, i + REPO_BATCH) });
          if (!res.ok) {
            failed = res.error;
            break outer;
          }
          created.push(...res.data.pages);
        }
      }
    }
    setBusy(false);
    if (created.length > 0) notifyTreeChanged();
    if (failed) return setError(failed);
    onClose();
    const first = created[0]?.id;
    if (first) navigate(hrefFor(first));
  }

  const togglePath = (repoId: string, path: string) =>
    setPicked((prev) => {
      const set = new Set(prev[repoId] ?? []);
      set.has(path) ? set.delete(path) : set.add(path);
      return { ...prev, [repoId]: set };
    });

  return (
    <Drawer open title={t(initialSource === "repo" ? "kb.syncGithub.title" : "kb.import.title")} onClose={onClose} dirty={count > 0 && !busy}>
      <div className="flex flex-col gap-4">
        <Segmented
          label={t("kb.import.source")}
          value={source}
          onChange={(v) => (setSource(v), setError(null))}
          options={[
            { value: "local", label: t("kb.import.source.local") },
            { value: "repo", label: t("kb.import.source.repo") },
          ]}
        />

        {source === "local" && (
          <section className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{t("kb.import.hint")}</p>
            <input ref={fileInput} type="file" accept=".md,.markdown,text/markdown" multiple hidden onChange={(e) => void readFiles(e.target.files).then(() => (e.target.value = ""))} />
            <button type="button" className={`${button.secondary} self-start`} onClick={() => fileInput.current?.click()}>
              <G.upload size={16} aria-hidden />
              {t("kb.import.pick")}
            </button>
            {local.length === 0 ? (
              <EmptyState compact>{t("kb.import.none")}</EmptyState>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {local.map((f, i) => (
                  <li key={`${f.name}:${i}`} className="flex h-10 items-center gap-2 px-3 text-sm">
                    <G.page size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <button type="button" className={button.sm.ghost} aria-label={t("task.close")} onClick={() => setLocal(local.filter((_, j) => j !== i))}>
                      <G.close size={16} strokeWidth={1.5} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {source === "repo" && (
          <section className="flex flex-col gap-3">
            {spaceKind !== "project" ? (
              <EmptyState>{t("kb.import.repoNotProject")}</EmptyState>
            ) : repos.state.status === "loading" ? (
              <Skeleton rows={5} height="h-9" />
            ) : repos.state.status === "error" ? (
              <LoadError error={repos.state.error} httpStatus={repos.state.httpStatus} />
            ) : repos.state.data.repos.length === 0 ? (
              <EmptyState>{t("kb.import.repoNone")}</EmptyState>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">{t("kb.import.repoHint")}</p>
                {(() => {
                  const all = repos.state.data.repos.filter((r) => !r.error);
                  const total = all.reduce((n, r) => n + r.files.length, 0);
                  if (all.length < 2 || total === 0) return null;
                  return (
                    <label className="flex h-9 cursor-pointer items-center gap-2 px-1 text-sm font-medium">
                      <Checkbox
                        className="size-4"
                        checked={repoCount === total ? true : repoCount > 0 ? "indeterminate" : false}
                        onCheckedChange={(checked) => setPicked(checked === true ? Object.fromEntries(all.map((r) => [r.id, new Set(r.files.map((f) => f.path))])) : {})}
                      />
                      {t("kb.import.selectEvery", { count: total })}
                    </label>
                  );
                })()}
                {repos.state.data.repos.map((repo) => (
                  <fieldset key={repo.id} className="flex flex-col gap-1">
                    <legend className="mb-1 font-mono text-xs text-muted-foreground">{repo.name}</legend>
                    {repo.error ? (
                      <ErrorText error={{ error: repo.error }} />
                    ) : repo.files.length === 0 ? (
                      <EmptyState compact>{t("kb.import.repoEmpty")}</EmptyState>
                    ) : (
                      <>
                        <label className="flex h-9 cursor-pointer items-center gap-2 px-1 text-sm text-muted-foreground">
                          <Checkbox
                            className="size-4"
                            checked={(picked[repo.id]?.size ?? 0) === repo.files.length ? true : (picked[repo.id]?.size ?? 0) > 0 ? "indeterminate" : false}
                            onCheckedChange={(checked) => setPicked((prev) => ({ ...prev, [repo.id]: checked === true ? new Set(repo.files.map((f) => f.path)) : new Set() }))}
                          />
                          {t("kb.import.selectAll")}
                        </label>
                        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                          {repo.files.map((f) => (
                            <li key={f.path}>
                              <label className="flex h-10 cursor-pointer items-center gap-2 px-3 text-sm hover:bg-accent">
                                <Checkbox className="size-4" checked={picked[repo.id]?.has(f.path) ?? false} onCheckedChange={() => togglePath(repo.id, f.path)} />
                                <span className="min-w-0 flex-1 truncate font-mono text-xs">{f.path}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                        {repo.truncated && <p className="text-xs text-muted-foreground">{t("kb.import.truncated")}</p>}
                      </>
                    )}
                  </fieldset>
                ))}
              </>
            )}
          </section>
        )}

        <ErrorText error={error} />
        <DrawerFooter>
          <button type="button" className={button.primary} disabled={count === 0 || busy} onClick={() => void run()}>
            {busy ? t("kb.import.running") : t("kb.import.run", { count })}
          </button>
        </DrawerFooter>
      </div>
    </Drawer>
  );
}

// ---------- 連結 ----------

type LinkMode = "sync" | "copy";

export function LinkDrawer({ spaceId, parentId, hrefFor, onClose }: { spaceId: string; parentId: string | null; hrefFor: (id: string) => string; onClose: () => void }) {
  const [mode, setMode] = useState<LinkMode>("sync");
  const [pick, setPick] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const spaces = useApi<{ spaces: TreeSpace[] }>("/kb/spaces");
  const first = spaces.state.status === "ready" ? spaces.state.data.spaces[0]?.id ?? null : null;
  const current = from ?? first;
  const pages = useApi<{ pages: PageNode[] }>(current ? `/kb/spaces/${current}/pages` : null);

  // 依樹狀順序攤平，縮排表示層級；搜尋時只留符合的一般頁面。
  const rows = useMemo(() => {
    if (pages.state.status !== "ready") return [];
    const all = pages.state.data.pages;
    const kids = new Map<string | null, PageNode[]>();
    for (const p of all) kids.set(p.parentId, [...(kids.get(p.parentId) ?? []), p]);
    const out: { page: PageNode; depth: number }[] = [];
    const walk = (pid: string | null, depth: number) => {
      for (const p of kids.get(pid) ?? []) {
        out.push({ page: p, depth });
        walk(p.id, depth + 1);
      }
    };
    walk(null, 0);
    const q = query.trim().toLowerCase();
    return q ? out.filter((r) => r.page.kind === "page" && (r.page.title || "").toLowerCase().includes(q)).map((r) => ({ ...r, depth: 0 })) : out;
  }, [pages.state, query]);

  useEffect(() => setPick(null), [current]);

  async function run() {
    if (!pick) return;
    setBusy(true);
    setError(null);
    const res = await api<{ id: string }>("POST", `/kb/spaces/${spaceId}/link`, { sourcePageId: pick, parentId, mode });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    notifyTreeChanged();
    onClose();
    navigate(hrefFor(res.data.id));
  }

  return (
    <Drawer open title={t("kb.link.title")} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t("kb.link.mode")}</h3>
          <Segmented
            label={t("kb.link.mode")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "sync", label: t("kb.link.mode.sync") },
              { value: "copy", label: t("kb.link.mode.copy") },
            ]}
          />
          <p className="text-xs text-muted-foreground">{t(mode === "sync" ? "kb.link.hint.sync" : "kb.link.hint.copy")}</p>
        </section>

        {spaces.state.status === "loading" ? (
          <Skeleton rows={5} height="h-9" />
        ) : spaces.state.status === "error" ? (
          <LoadError error={spaces.state.error} httpStatus={spaces.state.httpStatus} />
        ) : (
          <section className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("kb.link.space")}
              <Select value={current ?? ""} onChange={(e) => setFrom(e.target.value)}>
                {spaces.state.data.spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.kind === "team" ? t("kb.link.space.team") : (s.name ?? "")}
                  </option>
                ))}
              </Select>
            </label>
            <Input type="search" placeholder={t("kb.link.search")} aria-label={t("kb.link.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
            {pages.state.status === "loading" ? (
              <Skeleton rows={5} height="h-9" />
            ) : pages.state.status === "error" ? (
              <LoadError error={pages.state.error} httpStatus={pages.state.httpStatus} />
            ) : rows.length === 0 ? (
              <EmptyState compact>{t("kb.link.empty")}</EmptyState>
            ) : (
              <ul role="radiogroup" aria-label={t("kb.link.title")} className="flex max-h-[45dvh] flex-col overflow-y-auto rounded-md border border-border">
                {rows.map(({ page, depth }) => {
                  const selectable = page.kind === "page";
                  return (
                    <li key={page.id}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={pick === page.id}
                        disabled={!selectable}
                        onClick={() => setPick(page.id)}
                        style={geo({ indent: 12 + depth * 16 })}
                        className={`ui-geo-indent flex h-9 w-full items-center gap-2 pr-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${selectable ? "hover:bg-accent" : "text-muted-foreground"} ${pick === page.id ? "bg-accent font-medium" : ""}`}
                      >
                        <PageIcon page={page} />
                        <span className="min-w-0 flex-1 truncate">{page.title || t("kb.untitled")}</span>
                        {pick === page.id && <G.check size={16} aria-hidden />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        <ErrorText error={error} />
        <DrawerFooter>
          <button type="button" className={button.primary} disabled={!pick || busy} onClick={() => void run()}>
            <G.link size={16} aria-hidden />
            {t("kb.link.run")}
          </button>
        </DrawerFooter>
      </div>
    </Drawer>
  );
}
