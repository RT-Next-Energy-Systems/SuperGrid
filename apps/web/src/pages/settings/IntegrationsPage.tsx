// 設定 › 外部整合（SYS-1、NTF-3、NTF-6、ADR 0051）：通知整合（Slack、Discord、Zulip）與外部系統（KiVo）。GitHub App 的憑證只放在伺服器的 .env，介面看不到也不能改。
// 個人的 Google 日曆在個人設定；全組織共用的 Google Calendar 已移除（ADR 0022）。
import { Input } from "@/components/ui/input";
import { useId, useState } from "react";
import { Forbidden } from "../../components/app/StateView";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G, providerGlyph } from "../../components/app/glyphs";
import { Segmented } from "../../components/app/Segmented";
import { button } from "../../components/app/styles";
import { Drawer, DrawerFooter, ErrorText, Field, LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import type { Me } from "../../lib/auth-client";
import { useApi } from "../../lib/use-api";
import { SettingsPage } from "./SettingsNav";

type Provider = "slack" | "discord" | "zulip";

interface Connection {
  id: string;
  provider: Provider;
  name: string;
  target: { siteUrl: string; stream: string; topic: string } | null;
  channels: { id: string; name: string }[];
  status: "connected" | "error";
  lastError: string | null;
}

const PROVIDERS: { value: Provider; label: string }[] = [
  { value: "slack", label: "Slack" },
  { value: "discord", label: "Discord" },
  { value: "zulip", label: "Zulip" },
];
const providerName = (p: string) => PROVIDERS.find((x) => x.value === p)?.label ?? p;

/** 統一的新增視窗：選系統後表單動態切換。 */
function AddConnection({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const formId = useId();
  const [provider, setProvider] = useState<Provider>("slack");
  const [form, setForm] = useState({ name: "", webhookUrl: "", siteUrl: "", botEmail: "", apiKey: "", stream: "", topic: "SuperGrid" });
  const [error, setError] = useState<(ApiError & { field?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res =
      provider === "zulip"
        ? await api("POST", "/integrations/zulip", { name: form.name, siteUrl: form.siteUrl, botEmail: form.botEmail, apiKey: form.apiKey, stream: form.stream, topic: form.topic })
        : await api("POST", "/integrations/webhooks", { provider, name: form.name, webhookUrl: form.webhookUrl });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    await onSaved();
    onClose();
  }

  return (
    <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
      <Segmented label={t("integrations.provider")} value={provider} onChange={setProvider} options={PROVIDERS} />
      {provider === "zulip" ? (
        <>
          <Field label={t("integrations.zulip.name")} htmlFor="ig-name">
            <Input id="ig-name" value={form.name} onChange={set("name")} required maxLength={100} autoFocus />
          </Field>
          <Field label={t("integrations.zulip.siteUrl")} htmlFor="zl-site">
            <Input id="zl-site" type="url" placeholder="https://" className={`font-mono`} value={form.siteUrl} onChange={set("siteUrl")} required />
          </Field>
          <Field label={t("integrations.zulip.botEmail")} htmlFor="zl-email">
            <Input id="zl-email" type="email" autoComplete="off" className={`font-mono`} value={form.botEmail} onChange={set("botEmail")} required />
          </Field>
          <Field label={t("integrations.zulip.apiKey")} htmlFor="zl-key">
            <Input id="zl-key" type="password" autoComplete="off" className={`font-mono`} value={form.apiKey} onChange={set("apiKey")} required minLength={8} />
          </Field>
          <Field label={t("integrations.zulip.stream")} htmlFor="zl-stream">
            <Input id="zl-stream" value={form.stream} onChange={set("stream")} required maxLength={60} />
          </Field>
          <Field label={t("integrations.zulip.topic")} htmlFor="zl-topic">
            <Input id="zl-topic" value={form.topic} onChange={set("topic")} required maxLength={60} />
          </Field>
        </>
      ) : (
        <>
          <Field label={t("integrations.channelName")} htmlFor="ig-name">
            <Input id="ig-name" value={form.name} onChange={set("name")} required maxLength={100} autoFocus />
          </Field>
          <Field label={t("integrations.webhookUrl")} htmlFor="ig-url">
            <Input id="ig-url" type="url" className={`font-mono`} value={form.webhookUrl} onChange={set("webhookUrl")} required />
          </Field>
        </>
      )}
      <ErrorText error={error} />
      <DrawerFooter>
        <button type="button" className={button.secondary} onClick={onClose}>
          {t("integrations.close")}
        </button>
        <button type="submit" form={formId} className={button.primary} disabled={busy}>
          {t("integrations.add")}
        </button>
      </DrawerFooter>
    </form>
  );
}

interface ExternalToken {
  id: string;
  name: string;
  prefix: string;
  status: "active" | "revoked" | "expired";
  lastUsedAt: string | null;
  createdAt: string;
}

interface ExternalClient {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
  scopes: string[];
  webhookUrl: string | null;
  webhookSigned: boolean;
  webhook: { delivered: number; pending: number; failed: number; lastDeliveredAt: string | null; lastError: string | null } | null;
  tokens: ExternalToken[];
}

const STALE_MS = 14 * 86_400_000;
/** 兩週以上沒用的有效 token：多半是輪替後忘了撤銷的舊 token。 */
const isStale = (tk: ExternalToken, now = Date.now()) => tk.status === "active" && now - Date.parse(tk.lastUsedAt ?? tk.createdAt) > STALE_MS;

/** 外部系統（ADR 0051）：KiVo 等以 service token 連線的系統。註冊與核發仍走 API；這裡看連線狀況、撤銷 token。 */
function ExternalClients() {
  const { state, reload } = useApi<{ clients: ExternalClient[] }>("/external-clients");
  const [revoking, setRevoking] = useState<{ client: ExternalClient; token: ExternalToken } | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  return (
    <SectionCard title={t("external.title")}>
      {state.status === "loading" && <Skeleton rows={2} />}
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {state.status === "ready" && state.data.clients.length === 0 && <p className="text-sm text-muted-foreground">{t("external.none")}</p>}
      <ul className="flex flex-col">
        {state.status === "ready" &&
          state.data.clients.map((cl) => {
            const live = cl.tokens.filter((tk) => tk.status === "active");
            const hook = cl.webhook;
            return (
              <li key={cl.id} className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0" data-testid={`ext-${cl.slug}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 truncate text-sm font-medium">{cl.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{cl.slug}</span>
                  <StatusDot tone={cl.status === "active" ? "ok" : "warn"}>{t(`external.status.${cl.status}`)}</StatusDot>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="shrink-0 font-medium text-foreground">{t("external.webhook")}</span>
                  {!cl.webhookUrl || !hook ? (
                    <span>{t("external.webhook.none")}</span>
                  ) : (
                    <>
                      <span className="min-w-0 truncate font-mono">{cl.webhookUrl.replace(/^https?:\/\//, "")}</span>
                      <StatusDot tone={hook.failed > 0 ? "danger" : hook.pending > 0 ? "warn" : "ok"}>{t("external.webhook.health", { delivered: hook.delivered, pending: hook.pending, failed: hook.failed })}</StatusDot>
                      {hook.lastDeliveredAt && <span>{t("external.webhook.lastDelivered", { time: formatRelative(hook.lastDeliveredAt) })}</span>}
                      {!cl.webhookSigned && <span className="text-warn">{t("external.webhook.unsigned")}</span>}
                      {hook.lastError && (hook.failed > 0 || hook.pending > 0) && <span className="min-w-0 break-all text-danger">{hook.lastError}</span>}
                      {hook.failed > 0 && (
                        <button
                          type="button"
                          className={`${button.sm.secondary} ml-auto`}
                          disabled={retrying === cl.id}
                          onClick={async () => {
                            setRetrying(cl.id);
                            await api("POST", `/external-clients/${cl.id}/webhook/retry`);
                            setRetrying(null);
                            await reload();
                          }}
                        >
                          {t("external.webhook.retry")}
                        </button>
                      )}
                    </>
                  )}
                </div>
                <ul className="flex flex-col">
                  {live.map((tk) => (
                    <li key={tk.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
                      <span className="shrink-0 text-xs font-medium">{t("external.tokens")}</span>
                      <span className="min-w-0 truncate text-sm">{tk.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">{tk.prefix}…</span>
                      <span className="text-xs text-muted-foreground">{tk.lastUsedAt ? t("ai.lastUsed", { time: formatRelative(tk.lastUsedAt) }) : t("ai.neverUsed")}</span>
                      {isStale(tk) && <span className="text-xs text-warn">{t("external.token.unusedHint")}</span>}
                      <button type="button" className={`${button.sm.danger} ml-auto`} onClick={() => setRevoking({ client: cl, token: tk })}>
                        {t("ai.revoke")}
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
      </ul>
      <ConfirmDialog
        open={Boolean(revoking)}
        message={t("external.revokeConfirm", { name: revoking?.token.name ?? "" })}
        confirmLabel={t("ai.revoke")}
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          const target = revoking!;
          setRevoking(null);
          await api("DELETE", `/external-clients/${target.client.id}/tokens/${target.token.id}`);
          await reload();
        }}
      />
    </SectionCard>
  );
}

export function IntegrationsPage({ me }: { me: Me }) {
  const allowed = me.permissions.includes("system.integrations.manage");
  const { state, reload } = useApi<{ connections: Connection[] }>(allowed ? "/integrations" : null);
  const [adding, setAdding] = useState(false);
  const [tested, setTested] = useState<string | null>(null);
  const [testFailed, setTestFailed] = useState<{ id: string; error: ApiError } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Connection | null>(null);

  if (!allowed) {
    return (
      <SettingsPage me={me}>
        <Forbidden permission="system.integrations.manage" />
      </SettingsPage>
    );
  }

  const connections = state.status === "ready" ? state.data.connections : [];

  return (
    <SettingsPage me={me}>
      <SectionCard
        title={t("integrations.notifications")}
        actions={
          <button type="button" className={button.sm.primary} aria-label={t("integrations.addConnection")} title={t("integrations.addConnection")} onClick={() => setAdding(true)}>
            <G.add size={16} aria-hidden />
          </button>
        }
      >
        {state.status === "loading" && <Skeleton rows={3} />}
        {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
        {state.status === "ready" && connections.length === 0 && <p className="text-sm text-muted-foreground">{t("integrations.noConnections")}</p>}
        <ul className="flex flex-col">
          {connections.map((c) => {
            const Icon = providerGlyph(c.provider);
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2 last:border-b-0" data-testid={`conn-${c.name}`}>
                <span className="flex min-w-0 items-center gap-2">
                  <Icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-xs font-medium">{providerName(c.provider)}</span>
                  <span className="min-w-0 truncate text-sm">{c.name}</span>
                </span>
                {c.target && <span className="min-w-0 truncate text-xs text-muted-foreground">{`${c.target.stream} › ${c.target.topic}`}</span>}
                <StatusDot tone={c.status === "connected" ? "ok" : "danger"}>{t(`integrations.status.${c.status}`)}</StatusDot>
                {c.lastError && <span className="text-xs text-danger">{c.lastError}</span>}
                {tested === c.id && (
                  <span role="status" className="text-xs text-ok">
                    {t("integrations.testOk")}
                  </span>
                )}
                {testFailed?.id === c.id && <ErrorText error={testFailed.error} />}
                <span className="ml-auto flex items-center gap-1">
                  <button
                    type="button"
                    className={button.sm.ghost}
                    disabled={testing === c.id}
                    onClick={async () => {
                      setTested(null);
                      setTestFailed(null);
                      setTesting(c.id);
                      const res = await api("POST", `/integrations/${c.id}/test`);
                      setTesting(null);
                      if (res.ok) setTested(c.id);
                      else setTestFailed({ id: c.id, error: res.error });
                      await reload();
                    }}
                  >
                    {t("integrations.test")}
                  </button>
                  <button type="button" className={button.sm.danger} onClick={() => setRemoving(c)}>
                    {t("integrations.remove")}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      <ExternalClients />

      <Drawer open={adding} title={t("integrations.addConnection")} onClose={() => setAdding(false)}>
        {adding && <AddConnection onClose={() => setAdding(false)} onSaved={reload} />}
      </Drawer>
      <ConfirmDialog
        open={Boolean(removing)}
        message={t("integrations.removeConfirm", { name: removing?.name ?? "" })}
        confirmLabel={t("integrations.remove")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing!;
          setRemoving(null);
          await api("DELETE", `/integrations/${target.id}`);
          await reload();
        }}
      />
    </SettingsPage>
  );
}
