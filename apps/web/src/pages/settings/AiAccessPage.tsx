// 個人設定的 AI 存取（ADR 0041、0042）：待核准、已連線的 AI、連接 AI（摺疊）、個人 token（摺疊）；
// 操作紀錄在獨立頁面 /settings/ai/activity；管理員另看成員的 AI 連線（摺疊）。
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import { AiScopeFields, type AiScopeValue } from "../../components/app/AiScopeFields";
import { CollapsibleCard } from "../../components/app/CollapsibleCard";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { MenuItem, Popover } from "../../components/app/Popover";
import { Reveal } from "../../components/app/Reveal";
import { EmptyState } from "../../components/app/StateView";
import { button, input } from "../../components/app/styles";
import { Badge, ErrorText, Field, Link, LoadError, SectionCard, Skeleton } from "../../components/app/ui";
import { t, tx } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { copyText } from "../../lib/clipboard";
import { formatFullDate, formatRelative } from "../../lib/format";
import { useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { useApi } from "../../lib/use-api";
import { SettingsPage } from "./SettingsNav";

type Mode = "read" | "write" | "delete";
interface Token {
  id: string;
  name: string;
  prefix?: string;
  mode: Mode;
  projectIds: string[];
  kb: boolean;
  kind: "pat" | "oauth";
  clientHost: string | null;
  status: "active" | "expired" | "revoked";
  expiresAt: string;
  lastUsedAt: string | null;
  createdAt: string;
}
interface Approval {
  id: string;
  tokenName: string;
  tool: string;
  status: "pending" | "approved" | "rejected" | "expired" | "failed";
  preview: { summary: string; items: Record<string, unknown>[] };
  expiresAt: string;
}
interface AdminToken extends Token {
  owner: string;
  actions: number;
  writes: number;
}

const UNUSED_MS = 14 * 24 * 60 * 60_000;
const MCP_URL = `${window.location.origin}/api/mcp`;
// Claude Code plugin（plugins/supergrid）：連線走 OAuth（ADR 0042），第一次使用時在瀏覽器登入並同意。
const PLUGIN_CMD = ["/plugin marketplace add RT-Next-Energy-Systems/SuperGrid", "/plugin install supergrid@supergrid"].join("\n");

export function AiAccessPage({ me }: { me: Me }) {
  const tokens = useApi<{ tokens: Token[] }>("/ai/tokens");
  const approvals = useApi<{ approvals: Approval[] }>("/ai/approvals");
  const projects = useApi<{ projects: { id: string; name: string }[] }>("/projects");
  const isAdmin = me.permissions.includes("system.members.manage");
  const [revoking, setRevoking] = useState<Token | null>(null);
  // 「成員的 AI 連線」也要跟著自己的建立與撤銷更新：換 key 重新載入。
  const [adminKey, setAdminKey] = useState(0);
  const reloadAll = () => {
    setAdminKey((k) => k + 1);
    return Promise.all([tokens.reload(), approvals.reload()]);
  };
  const projectList = projects.state.status === "ready" ? projects.state.data.projects : [];
  const projectName = new Map(projectList.map((p) => [p.id, p.name]));
  // 撤銷後的連線不再列出（它做過的事仍在操作紀錄）。
  const live = (kind: Token["kind"]) => (tokens.state.status === "ready" ? tokens.state.data.tokens.filter((tk) => tk.kind === kind && tk.status !== "revoked") : []);
  const apps = live("oauth");
  const pats = live("pat");

  return (
    <SettingsPage me={me}>
      <p className="text-sm text-muted-foreground">{t("ai.intro")}</p>
      <Approvals state={approvals.state} onChange={reloadAll} />

      <SectionCard title={t("ai.apps")}>
        <TokenList state={tokens.state} list={apps} empty={t("ai.apps.empty")} projectName={projectName} projects={projectList} onRevoke={setRevoking} onChanged={reloadAll} />
      </SectionCard>

      {/* 沒有任何連線時展開，引導第一次連接；之後收合，不佔版面。 */}
      {tokens.state.status === "ready" && <ConnectCard defaultOpen={apps.length === 0} />}

      <Link
        href="/settings/ai/activity"
        className="flex min-h-11 items-center gap-2 rounded-md border bg-card px-4 py-2 transition-colors duration-120 ease-out hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <G.history size={16} aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="text-base font-medium">{t("ai.actions")}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{t("ai.actions.link")}</span>
        <G.chevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" />
      </Link>

      <CollapsibleCard title={t("ai.tokens")} summary={t("ai.tokens.summary")}>
        <CreateToken projects={projectList} onCreated={reloadAll} />
        <TokenList state={tokens.state} list={pats} empty={t("ai.tokens.empty")} projectName={projectName} projects={projectList} onRevoke={setRevoking} onChanged={reloadAll} />
      </CollapsibleCard>

      {isAdmin && <AdminTokens key={adminKey} />}

      <ConfirmDialog
        open={revoking !== null}
        message={t("ai.revokeConfirm")}
        confirmLabel={t("ai.revoke")}
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          const target = revoking!;
          setRevoking(null);
          await api("POST", `/ai/tokens/${target.id}/revoke`);
          await reloadAll();
        }}
      />
    </SettingsPage>
  );
}

/** 連線的 AI（OAuth）與個人 token 共用同一種清單：兩行一列，主要動作是撤銷，其餘收進「更多」。 */
function TokenList({
  state,
  list,
  empty,
  projectName,
  projects,
  onRevoke,
  onChanged,
}: {
  state: ReturnType<typeof useApi<{ tokens: Token[] }>>["state"];
  list: Token[];
  empty: string;
  projectName: Map<string, string>;
  projects: { id: string; name: string }[];
  onRevoke: (token: Token) => void;
  onChanged: () => Promise<unknown>;
}) {
  if (state.status === "loading") return <Skeleton rows={2} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  if (list.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="flex flex-col">
      {list.map((tk) => (
        <TokenRow key={tk.id} tk={tk} projectName={projectName} projects={projects} onRevoke={onRevoke} onChanged={onChanged} />
      ))}
    </ul>
  );
}

function TokenRow({
  tk,
  projectName,
  projects,
  onRevoke,
  onChanged,
}: {
  tk: Token;
  projectName: Map<string, string>;
  projects: { id: string; name: string }[];
  onRevoke: (token: Token) => void;
  onChanged: () => Promise<unknown>;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  // 調整範圍（AI-3）：在這一列下方原地展開（Reveal），改完立刻生效，AI 不必重新連線。
  const [editing, setEditing] = useState(false);
  const [scope, setScope] = useState<AiScopeValue>({ mode: tk.mode, projectIds: tk.projectIds, kb: tk.kb, days: "30" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const unused = tk.status === "active" && Date.now() - new Date(tk.lastUsedAt ?? tk.createdAt).getTime() > UNUSED_MS;
  const meta = [scopeText(tk, projectName), tk.lastUsedAt ? t("ai.lastUsed", { time: formatRelative(tk.lastUsedAt) }) : t("ai.neverUsed")].join(" ・ ");
  const close = () => setAnchor(null);
  const startEdit = () => {
    setScope({ mode: tk.mode, projectIds: tk.projectIds, kb: tk.kb, days: "30" });
    setError(null);
    setEditing(true);
  };
  const changed = scope.mode !== tk.mode || scope.kb !== tk.kb || scope.projectIds.length !== tk.projectIds.length || scope.projectIds.some((p) => !tk.projectIds.includes(p));
  async function save() {
    setSaving(true);
    setError(null);
    const res = await api("PATCH", `/ai/tokens/${tk.id}`, { mode: scope.mode, projectIds: scope.projectIds, kb: scope.kb });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    setEditing(false);
    showToast({ message: t("ai.scope.saved") });
    await onChanged();
  }
  return (
    <li className="flex flex-col border-b border-border py-2.5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">{tk.name}</span>
            {tk.kind === "pat" && <span className="shrink-0 font-mono text-xs text-muted-foreground">{tk.prefix}…</span>}
            {/* 有效是預設狀態，不用標出來；只標例外。 */}
            {tk.status === "expired" && <Badge tone="idle">{t("ai.status.expired")}</Badge>}
            {unused && <Badge tone="warn">{t("ai.unusedHint")}</Badge>}
          </div>
          <span className="truncate text-xs text-muted-foreground" title={meta}>
            {meta}
          </span>
        </div>
        <button type="button" className={button.sm.secondary} aria-expanded={editing} onClick={() => (editing ? setEditing(false) : startEdit())}>
          {t("ai.scope.edit")}
        </button>
        <button type="button" className={button.sm.ghost} aria-haspopup="dialog" aria-label={t("ai.more")} title={t("ai.more")} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
          <G.more size={16} aria-hidden />
        </button>
        <Popover anchor={anchor} open={anchor !== null} onClose={close} width={200} label={t("ai.more")}>
          <MenuItem
            onClick={async () => {
              close();
              const res = await api("PATCH", `/ai/tokens/${tk.id}`, { expiresInDays: 30 });
              if (!res.ok) showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
              await onChanged();
            }}
          >
            {t("ai.extend")}
          </MenuItem>
          <MenuItem
            icon={<G.undo size={14} aria-hidden />}
            onClick={async () => {
              close();
              const res = await api<{ undone: number; failed: unknown[] }>("POST", `/ai/tokens/${tk.id}/undo-all`);
              if (!res.ok) return showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
              showToast({ message: res.data.failed.length ? t("ai.undoAll.partial", { n: res.data.undone, failed: res.data.failed.length }) : t("ai.undoAll.done", { n: res.data.undone }) });
              await onChanged();
            }}
          >
            {t("ai.undoAll")}
          </MenuItem>
          <MenuItem
            danger
            onClick={() => {
              close();
              onRevoke(tk);
            }}
          >
            {t("ai.revoke")}
          </MenuItem>
        </Popover>
      </div>
      <Reveal open={editing}>
        <div className="mt-3 flex flex-col gap-3 rounded-md border bg-muted/30 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <AiScopeFields idPrefix={`ai-edit-${tk.id}`} value={scope} onChange={setScope} projects={projects} days={null} />
          </div>
          <p className="text-xs text-muted-foreground">{t("ai.scope.hint")}</p>
          <ErrorText error={error} />
          <div className="flex gap-2">
            <button type="button" className={button.sm.primary} disabled={!changed || saving} onClick={() => void save()}>
              {t("ai.scope.save")}
            </button>
            <button type="button" className={button.sm.secondary} onClick={() => setEditing(false)}>
              {t("ai.scope.cancel")}
            </button>
          </div>
        </div>
      </Reveal>
    </li>
  );
}

function scopeText(tk: Token, names: Map<string, string>) {
  const parts = [t(`ai.mode.${tk.mode}`)];
  if (tk.projectIds.length === 1) parts.push(names.get(tk.projectIds[0]!) ?? t("ai.projects.count", { n: 1 }));
  else if (tk.projectIds.length > 1) parts.push(t("ai.projects.count", { n: tk.projectIds.length }));
  if (tk.kb) parts.push(t("ai.kb"));
  return parts.join(" ・ ");
}

/** 待核准：沒有任何待核准時整塊不出現，不佔版面（收件匣的通知連到 #approvals）。 */
function Approvals({ state, onChange }: { state: ReturnType<typeof useApi<{ approvals: Approval[] }>>["state"]; onChange: () => Promise<unknown> }) {
  const focus = useSearch().get("approval");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (focus && state.status === "ready") document.getElementById(`approval-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, state.status]);
  if (state.status === "loading") return <Skeleton rows={2} />;
  if (state.status === "error") return <LoadError error={state.error} />;
  if (state.data.approvals.length === 0) return null;

  async function decide(a: Approval, decision: "approve" | "reject") {
    setBusy(a.id);
    const res = await api<{ summary?: string }>("POST", `/ai/approvals/${a.id}/${decision}`);
    setBusy(null);
    if (!res.ok) showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
    await onChange();
  }

  return (
    <SectionCard id="approvals" title={t("ai.approvals")}>
      <ul className="flex flex-col gap-3">
        {state.data.approvals.map((a) => (
          <li key={a.id} id={`approval-${a.id}`} className={`flex flex-col gap-2 rounded-md border p-3 ${focus === a.id ? "border-ring" : ""}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <G.warning size={16} aria-hidden className="text-warn" />
              <span className="text-sm font-medium">{a.preview.summary}</span>
              <span className="text-xs text-muted-foreground">{t("ai.approval.by", { name: a.tokenName })}</span>
              <span className="text-xs text-muted-foreground">{t("ai.approval.expires", { time: formatFullDate(a.expiresAt) })}</span>
            </div>
            {/* 伺服器算出的實際差異（AI-5），不是 AI 寫的描述。 */}
            <ul className="flex flex-col gap-1 rounded-md bg-muted/50 p-2 text-xs">
              {a.preview.items.map((item, i) => (
                <li key={i} className="flex flex-col gap-0.5">
                  <span className="font-medium">{String(item.title ?? item.taskId ?? "")}</span>
                  {Array.isArray(item.changes) &&
                    (item.changes as { field: string; from: unknown; to: unknown }[]).map((ch) => (
                      <span key={ch.field} className="text-muted-foreground">
                        {ch.field}：{show(ch.from)} → {show(ch.to)}
                      </span>
                    ))}
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button type="button" disabled={busy === a.id} className={button.sm.primary} onClick={() => void decide(a, "approve")}>
                {t("ai.approve")}
              </button>
              <button type="button" disabled={busy === a.id} className={button.sm.secondary} onClick={() => void decide(a, "reject")}>
                {t("ai.reject")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? v.join("、") || "—" : String(v));

/** 主要的連線方式（ADR 0042）：在 AI 貼上網址，跳出 SuperGrid 的登入與同意頁。 */
function ConnectCard({ defaultOpen }: { defaultOpen: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(key: string, text: string) {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    }
  }
  const rows: [string, string, string][] = [
    ["url", t("ai.connect.url"), MCP_URL],
    ["code", t("ai.connect.claudeCode"), `claude mcp add --transport http supergrid ${MCP_URL}`],
    ["plugin", t("ai.connect.plugin"), PLUGIN_CMD],
  ];
  return (
    <CollapsibleCard title={t("ai.connect")} summary={t("ai.connect.summary")} defaultOpen={defaultOpen}>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>{t("ai.connect.step1")}</li>
        <li>{t("ai.connect.step2")}</li>
        <li>{t("ai.connect.step3")}</li>
      </ol>
      {rows.map(([key, label, text]) => (
        <div key={key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{label}</span>
            <button type="button" className={button.sm.ghost} onClick={() => void copy(key, text)}>
              <G.copy size={14} aria-hidden />
              {copied === key ? t("ai.copied") : t("ai.copy")}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">{text}</pre>
        </div>
      ))}
    </CollapsibleCard>
  );
}

const EMPTY_SCOPE: AiScopeValue = { mode: "read", projectIds: [], kb: false, days: "30" };

/** 個人 token（進階）：給腳本或不支援 OAuth 的客戶端。 */
function CreateToken({ projects, onCreated }: { projects: { id: string; name: string }[]; onCreated: () => Promise<unknown> }) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<AiScopeValue>(EMPTY_SCOPE);
  const [error, setError] = useState<ApiError | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(key: string, text: string) {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    }
  }

  const claudeCmd = created ? `claude mcp add --transport http supergrid ${MCP_URL} --header "Authorization: Bearer ${created}"` : "";
  const json = created ? JSON.stringify({ mcpServers: { supergrid: { type: "http", url: MCP_URL, headers: { Authorization: `Bearer ${created}` } } } }, null, 2) : "";

  if (created) {
    return (
      <div className="flex flex-col gap-3 rounded-md border p-3">
        <p className="text-sm text-warn">{t("ai.created")}</p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 font-mono text-xs">{created}</code>
          <button type="button" className={button.sm.secondary} onClick={() => void copy("token", created)}>
            {copied === "token" ? t("ai.copied") : t("ai.copy")}
          </button>
        </div>
        {[
          ["claude", t("ai.setup.claude"), claudeCmd],
          ["json", t("ai.setup.json"), json],
        ].map(([key, label, text]) => (
          <div key={key} className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{label}</span>
              <button type="button" className={button.sm.ghost} onClick={() => void copy(key!, text!)}>
                {copied === key ? t("ai.copied") : t("ai.copy")}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">{text}</pre>
          </div>
        ))}
        <div>
          <button type="button" className={button.sm.primary} onClick={() => setCreated(null)}>
            {t("ai.hide")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const res = await api<{ token: string }>("POST", "/ai/tokens", { name, mode: scope.mode, projectIds: scope.projectIds, kb: scope.kb, expiresInDays: Number(scope.days) });
        if (!res.ok) return setError(res.error);
        setCreated(res.data.token);
        setName("");
        setScope(EMPTY_SCOPE);
        await onCreated();
      }}
    >
      <p className="text-xs text-muted-foreground">{t("ai.tokens.hint")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("ai.name")} htmlFor="ai-name" required>
          <Input id="ai-name" required className={`w-48`} placeholder={t("ai.namePlaceholder")} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <AiScopeFields idPrefix="ai" value={scope} onChange={setScope} projects={projects} />
        <button type="submit" className={button.sm.primary}>
          {t("ai.create")}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">{t("ai.scopeHint")}</p>
      <ErrorText error={error} />
    </form>
  );
}

/** 管理員：每位成員目前連著的 AI（只列有效的），可強制撤銷；預設收合。 */
function AdminTokens() {
  const { state, reload } = useApi<{ tokens: AdminToken[] }>("/ai/admin/tokens");
  const [revoking, setRevoking] = useState<AdminToken | null>(null);
  const live = state.status === "ready" ? state.data.tokens.filter((tk) => tk.status === "active") : [];
  return (
    <CollapsibleCard title={t("ai.admin")} summary={state.status === "ready" ? t("ai.admin.count", { n: live.length }) : undefined}>
      <p className="text-xs text-muted-foreground">{t("ai.admin.hint")}</p>
      {state.status === "loading" && <Skeleton rows={2} />}
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {state.status === "ready" &&
        (live.length === 0 ? (
          <EmptyState>{t("ai.admin.empty")}</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {live.map((tk) => (
              <li key={tk.id} className="flex items-center gap-3 border-b border-border py-2.5 first:pt-0 last:border-b-0 last:pb-0">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">
                    {tk.owner} ・ {tk.name}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[t("ai.admin.usage", { n: tk.actions, writes: tk.writes }), tk.lastUsedAt ? t("ai.lastUsed", { time: formatRelative(tk.lastUsedAt) }) : t("ai.neverUsed")].join(" ・ ")}
                  </span>
                </div>
                <button type="button" className={button.sm.danger} onClick={() => setRevoking(tk)}>
                  {t("ai.revoke")}
                </button>
              </li>
            ))}
          </ul>
        ))}
      <ConfirmDialog
        open={revoking !== null}
        message={t("ai.revokeConfirm")}
        confirmLabel={t("ai.revoke")}
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          const target = revoking!;
          setRevoking(null);
          await api("POST", `/ai/admin/tokens/${target.id}/revoke`);
          await reload();
        }}
      />
    </CollapsibleCard>
  );
}
