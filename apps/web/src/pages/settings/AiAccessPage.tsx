// 個人設定的 AI 存取（AI-3、AI-5、AI-6，ADR 0041）：token、待核准、操作紀錄與復原；管理員另看所有成員的 token。
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { MenuItem, Popover } from "../../components/app/Popover";
import { Select } from "../../components/app/Select";
import { EmptyState } from "../../components/app/StateView";
import { Switch } from "../../components/app/Switch";
import { button, input } from "../../components/app/styles";
import { Badge, ErrorText, Field, LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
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
interface Action {
  id: number;
  tokenName: string;
  tool: string;
  level: 1 | 2 | 3;
  outcome: string;
  summary: string;
  canUndo: boolean;
  undoneAt: string | null;
  createdAt: string;
}
interface AdminToken extends Token {
  owner: string;
  actions: number;
  writes: number;
}

const MODES: Mode[] = ["read", "write", "delete"];
const DAYS = ["7", "30", "90", "365"] as const;
const UNUSED_MS = 14 * 24 * 60 * 60_000;
// Claude Code plugin（plugins/supergrid）：token 在啟用時輸入，不放進指令。
const PLUGIN_CMD = ["/plugin marketplace add RT-Next-Energy-Systems/SuperGrid", "/plugin install supergrid@supergrid"].join("\n");
const TONE = { active: "ok", expired: "idle", revoked: "idle" } as const;

export function AiAccessPage({ me }: { me: Me }) {
  const tokens = useApi<{ tokens: Token[] }>("/ai/tokens");
  const approvals = useApi<{ approvals: Approval[] }>("/ai/approvals");
  const actions = useApi<{ actions: Action[] }>("/ai/actions?limit=50");
  const projects = useApi<{ projects: { id: string; name: string }[] }>("/projects");
  const isAdmin = me.permissions.includes("system.members.manage");
  const [revoking, setRevoking] = useState<Token | null>(null);
  // 「所有成員」的清單也要跟著自己的建立與撤銷更新：換 key 重新載入。
  const [adminKey, setAdminKey] = useState(0);
  const reloadAll = () => {
    setAdminKey((k) => k + 1);
    return Promise.all([tokens.reload(), approvals.reload(), actions.reload()]);
  };
  const projectName = new Map((projects.state.status === "ready" ? projects.state.data.projects : []).map((p) => [p.id, p.name]));

  return (
    <SettingsPage me={me}>
      <p className="text-sm text-muted-foreground">{t("ai.intro")}</p>
      <Approvals state={approvals.state} onChange={reloadAll} />
      <CreateToken projects={projects.state.status === "ready" ? projects.state.data.projects : []} onCreated={reloadAll} />

      <SectionCard title={t("ai.tokens")}>
        {tokens.state.status === "loading" && <Skeleton rows={3} />}
        {tokens.state.status === "error" && <LoadError error={tokens.state.error} />}
        {tokens.state.status === "ready" &&
          (tokens.state.data.tokens.length === 0 ? (
            <EmptyState>{t("ai.tokens.empty")}</EmptyState>
          ) : (
            <ul className="flex flex-col">
              {tokens.state.data.tokens.map((tk) => (
                <li key={tk.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2 last:border-b-0">
                  <span className="text-sm font-medium">{tk.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{tk.prefix}…</span>
                  <StatusDot tone={TONE[tk.status]}>{t(`ai.status.${tk.status}`)}</StatusDot>
                  <span className="text-xs text-muted-foreground">{scopeText(tk, projectName)}</span>
                  <span className="text-xs text-muted-foreground">{tk.lastUsedAt ? t("ai.lastUsed", { time: formatRelative(tk.lastUsedAt) }) : t("ai.neverUsed")}</span>
                  {tk.status === "active" && Date.now() - new Date(tk.lastUsedAt ?? tk.createdAt).getTime() > UNUSED_MS && <Badge tone="warn">{t("ai.unusedHint")}</Badge>}
                  <span className="flex-1" />
                  {tk.status !== "revoked" && (
                    <button
                      type="button"
                      className={button.sm.ghost}
                      onClick={async () => {
                        await api("PATCH", `/ai/tokens/${tk.id}`, { expiresInDays: 30 });
                        await tokens.reload();
                      }}
                    >
                      {t("ai.extend")}
                    </button>
                  )}
                  <button
                    type="button"
                    className={button.sm.ghost}
                    onClick={async () => {
                      const res = await api<{ undone: number; failed: unknown[] }>("POST", `/ai/tokens/${tk.id}/undo-all`);
                      if (!res.ok) return showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
                      showToast({ message: res.data.failed.length ? t("ai.undoAll.partial", { n: res.data.undone, failed: res.data.failed.length }) : t("ai.undoAll.done", { n: res.data.undone }) });
                      await actions.reload();
                    }}
                  >
                    {t("ai.undoAll")}
                  </button>
                  {tk.status !== "revoked" && (
                    <button type="button" className={button.sm.danger} onClick={() => setRevoking(tk)}>
                      {t("ai.revoke")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ))}
      </SectionCard>

      <SectionCard title={t("ai.actions")}>
        {actions.state.status === "loading" && <Skeleton rows={4} />}
        {actions.state.status === "error" && <LoadError error={actions.state.error} />}
        {actions.state.status === "ready" &&
          (actions.state.data.actions.length === 0 ? (
            <EmptyState>{t("ai.actions.empty")}</EmptyState>
          ) : (
            <ul className="flex flex-col">
              {actions.state.data.actions.map((a) => (
                <li key={a.id} className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-1.5 last:border-b-0">
                  <Badge tone={a.level === 3 ? "warn" : "idle"}>{t(`ai.level.${a.level}`)}</Badge>
                  <span className="min-w-0 flex-1 truncate text-sm">{a.summary || a.tool}</span>
                  {a.outcome !== "ok" && <span className="text-xs text-danger">{tx(`ai.outcome.${a.outcome}`, a.outcome)}</span>}
                  <span className="text-xs text-muted-foreground">{a.tokenName}</span>
                  <span className="text-xs text-muted-foreground" title={formatFullDate(a.createdAt)}>
                    {formatRelative(a.createdAt)}
                  </span>
                  {a.undoneAt ? (
                    <span className="text-xs text-muted-foreground">{t("ai.undone")}</span>
                  ) : (
                    a.canUndo && (
                      <button
                        type="button"
                        className={button.sm.ghost}
                        onClick={async () => {
                          const res = await api("POST", `/ai/actions/${a.id}/undo`);
                          if (!res.ok) showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
                          await actions.reload();
                        }}
                      >
                        <G.undo size={14} aria-hidden />
                        {t("ai.undo")}
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
          ))}
      </SectionCard>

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

function scopeText(tk: Token, names: Map<string, string>) {
  const parts = [t(`ai.mode.${tk.mode}`)];
  if (tk.projectIds.length === 1) parts.push(names.get(tk.projectIds[0]!) ?? t("ai.projects.count", { n: 1 }));
  else if (tk.projectIds.length > 1) parts.push(t("ai.projects.count", { n: tk.projectIds.length }));
  if (tk.kb) parts.push(t("ai.kb"));
  return parts.join(" · ");
}

function Approvals({ state, onChange }: { state: ReturnType<typeof useApi<{ approvals: Approval[] }>>["state"]; onChange: () => Promise<unknown> }) {
  const focus = useSearch().get("approval");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (focus && state.status === "ready") document.getElementById(`approval-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, state.status]);
  if (state.status === "loading") return <Skeleton rows={2} />;
  if (state.status === "error") return <LoadError error={state.error} />;

  async function decide(a: Approval, decision: "approve" | "reject") {
    setBusy(a.id);
    const res = await api<{ summary?: string }>("POST", `/ai/approvals/${a.id}/${decision}`);
    setBusy(null);
    if (!res.ok) showToast({ tone: "error", message: tx(`error.${res.error.error}`, res.error.error) });
    await onChange();
  }

  return (
    <SectionCard id="approvals" title={t("ai.approvals")}>
      {state.data.approvals.length === 0 ? (
        <EmptyState>{t("ai.approvals.empty")}</EmptyState>
      ) : (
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
      )}
    </SectionCard>
  );
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : Array.isArray(v) ? v.join("、") || "—" : String(v));

function CreateToken({ projects, onCreated }: { projects: { id: string; name: string }[]; onCreated: () => Promise<unknown> }) {
  const [form, setForm] = useState({ name: "", mode: "read" as Mode, projectIds: [] as string[], kb: false, days: "30" });
  const [error, setError] = useState<ApiError | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const pickRef = useRef<HTMLButtonElement>(null);
  const endpoint = `${window.location.origin}/api/mcp`;

  async function copy(key: string, text: string) {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    }
  }

  const claudeCmd = created ? `claude mcp add --transport http supergrid ${endpoint} --header "Authorization: Bearer ${created}"` : "";
  const json = created ? JSON.stringify({ mcpServers: { supergrid: { type: "http", url: endpoint, headers: { Authorization: `Bearer ${created}` } } } }, null, 2) : "";
  const picked = form.projectIds.length === 0 ? t("ai.projects.none") : form.projectIds.length === 1 ? (projects.find((p) => p.id === form.projectIds[0])?.name ?? "") : t("ai.projects.count", { n: form.projectIds.length });

  return (
    <SectionCard title={t("ai.new")}>
      {created ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-warn">{t("ai.created")}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 font-mono text-xs">{created}</code>
            <button type="button" className={button.sm.secondary} onClick={() => void copy("token", created)}>
              {copied === "token" ? t("ai.copied") : t("ai.copy")}
            </button>
          </div>
          <p className="text-sm font-medium">{t("ai.setup")}</p>
          {[
            ["plugin", t("ai.setup.plugin"), PLUGIN_CMD],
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
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            const res = await api<{ token: string }>("POST", "/ai/tokens", { name: form.name, mode: form.mode, projectIds: form.projectIds, kb: form.kb, expiresInDays: Number(form.days) });
            if (!res.ok) return setError(res.error);
            setCreated(res.data.token);
            setForm({ name: "", mode: "read", projectIds: [], kb: false, days: "30" });
            await onCreated();
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("ai.name")} htmlFor="ai-name" required>
              <input id="ai-name" required className={`${input} w-48`} placeholder={t("ai.namePlaceholder")} value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label={t("ai.mode")} htmlFor="ai-mode">
              <Select id="ai-mode" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Mode })}>
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {t(`ai.mode.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("ai.projects")}>
              <button ref={pickRef} type="button" aria-haspopup="menu" aria-expanded={pickOpen} className={`${button.sm.secondary} h-9 max-w-56`} onClick={() => setPickOpen((o) => !o)}>
                <span className="truncate">{picked}</span>
                <G.chevronDown size={14} aria-hidden />
              </button>
            </Field>
            <Field label={t("ai.expires")} htmlFor="ai-days">
              <Select id="ai-days" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {t("ai.days", { n: d })}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("ai.kb")}>
              <div className="flex h-9 items-center">
                <Switch checked={form.kb} onChange={(kb) => setForm({ ...form, kb })} label={t("ai.kb")} />
              </div>
            </Field>
            <button type="submit" className={button.sm.primary}>
              {t("ai.create")}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">{t("ai.scopeHint")}</p>
          <ErrorText error={error} />
          <Popover anchor={pickRef.current} open={pickOpen} onClose={() => setPickOpen(false)} label={t("ai.projects")} width={260}>
            {projects.map((p) => {
              const on = form.projectIds.includes(p.id);
              return (
                <MenuItem
                  key={p.id}
                  active={on}
                  icon={on ? <G.check size={14} /> : <span />}
                  onClick={() => setForm({ ...form, projectIds: on ? form.projectIds.filter((x) => x !== p.id) : [...form.projectIds, p.id] })}
                >
                  {p.name}
                </MenuItem>
              );
            })}
          </Popover>
        </form>
      )}
    </SectionCard>
  );
}

function AdminTokens() {
  const { state, reload } = useApi<{ tokens: AdminToken[] }>("/ai/admin/tokens");
  const [revoking, setRevoking] = useState<AdminToken | null>(null);
  return (
    <SectionCard title={t("ai.admin")}>
      <p className="text-xs text-muted-foreground">{t("ai.admin.hint")}</p>
      {state.status === "loading" && <Skeleton rows={2} />}
      {state.status === "error" && <LoadError error={state.error} />}
      {state.status === "ready" &&
        (state.data.tokens.length === 0 ? (
          <EmptyState>{t("ai.tokens.empty")}</EmptyState>
        ) : (
          <ul className="flex flex-col">
            {state.data.tokens.map((tk) => (
              <li key={tk.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2 last:border-b-0">
                <span className="text-sm font-medium">{tk.owner}</span>
                <span className="text-sm">{tk.name}</span>
                <StatusDot tone={TONE[tk.status]}>{t(`ai.status.${tk.status}`)}</StatusDot>
                <span className="text-xs text-muted-foreground">{t("ai.admin.actions", { n: tk.actions, writes: tk.writes })}</span>
                <span className="text-xs text-muted-foreground">{tk.lastUsedAt ? t("ai.lastUsed", { time: formatRelative(tk.lastUsedAt) }) : t("ai.neverUsed")}</span>
                <span className="flex-1" />
                {tk.status !== "revoked" && (
                  <button type="button" className={button.sm.danger} onClick={() => setRevoking(tk)}>
                    {t("ai.revoke")}
                  </button>
                )}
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
    </SectionCard>
  );
}
