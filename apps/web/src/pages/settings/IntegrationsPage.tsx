// 設定 › 外部整合（SYS-1、SYS-4、NTF-3、NTF-6）：通知整合（Slack、Discord、Zulip）與 GitHub App。
// 個人的 Google 日曆在個人設定；全組織共用的 Google Calendar 已移除（ADR 0022）。
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G, providerGlyph } from "../../components/app/glyphs";
import { Segmented } from "../../components/app/Segmented";
import { button, input, textarea } from "../../components/app/styles";
import { Drawer, ErrorText, Field, LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { permissionLabel, t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { useApi } from "../../lib/use-api";
import { SettingsNav } from "./SettingsNav";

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

interface GithubInfo {
  enabled: boolean;
  fields: { field: "appId" | "privateKey" | "webhookSecret" | "clientId" | "clientSecret" | "slug"; configured: boolean; source: "database" | "env" | null; value: string | null }[];
  webhookUrl: string;
  callbackUrl: string;
  installUrl: string | null;
}

const GITHUB_FIELDS = ["appId", "privateKey", "webhookSecret", "clientId", "clientSecret", "slug"] as const;
const SECRET = new Set(["privateKey", "webhookSecret", "clientSecret"]);

/** 統一的新增視窗：選系統後表單動態切換。 */
function AddConnection({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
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
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Segmented label={t("integrations.provider")} value={provider} onChange={setProvider} options={PROVIDERS} />
      {provider === "zulip" ? (
        <>
          <Field label={t("integrations.zulip.name")} htmlFor="ig-name">
            <input id="ig-name" className={input} value={form.name} onChange={set("name")} required maxLength={100} autoFocus />
          </Field>
          <Field label={t("integrations.zulip.siteUrl")} htmlFor="zl-site">
            <input id="zl-site" type="url" placeholder="https://" className={`${input} font-mono`} value={form.siteUrl} onChange={set("siteUrl")} required />
          </Field>
          <Field label={t("integrations.zulip.botEmail")} htmlFor="zl-email">
            <input id="zl-email" type="email" autoComplete="off" className={`${input} font-mono`} value={form.botEmail} onChange={set("botEmail")} required />
          </Field>
          <Field label={t("integrations.zulip.apiKey")} htmlFor="zl-key">
            <input id="zl-key" type="password" autoComplete="off" className={`${input} font-mono`} value={form.apiKey} onChange={set("apiKey")} required minLength={8} />
          </Field>
          <Field label={t("integrations.zulip.stream")} htmlFor="zl-stream">
            <input id="zl-stream" className={input} value={form.stream} onChange={set("stream")} required maxLength={60} />
          </Field>
          <Field label={t("integrations.zulip.topic")} htmlFor="zl-topic">
            <input id="zl-topic" className={input} value={form.topic} onChange={set("topic")} required maxLength={60} />
          </Field>
        </>
      ) : (
        <>
          <Field label={t("integrations.channelName")} htmlFor="ig-name">
            <input id="ig-name" className={input} value={form.name} onChange={set("name")} required maxLength={100} autoFocus />
          </Field>
          <Field label={t("integrations.webhookUrl")} htmlFor="ig-url">
            <input id="ig-url" type="url" className={`${input} font-mono`} value={form.webhookUrl} onChange={set("webhookUrl")} required />
          </Field>
        </>
      )}
      <ErrorText error={error} />
      <div className="flex gap-2">
        <button type="submit" className={button.primary} disabled={busy}>
          {t("integrations.add")}
        </button>
        <button type="button" className={button.secondary} onClick={onClose}>
          {t("integrations.close")}
        </button>
      </div>
    </form>
  );
}

function GithubApp() {
  const { state, reload, setState } = useApi<GithubInfo>("/integrations/github-app");
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<(ApiError & { field?: string }) | null>(null);
  const [saved, setSaved] = useState(false);
  const [clearing, setClearing] = useState(false);

  const info = state.status === "ready" ? state.data : null;
  const dirty = Object.values(values).some((v) => v !== "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const body = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ""));
    const res = await api<GithubInfo>("PUT", "/integrations/github-app", body);
    if (!res.ok) return setError(res.error);
    setValues({});
    setSaved(true);
    setState({ status: "ready", data: res.data });
  }

  return (
    <SectionCard
      id="github-app"
      title={t("integrations.github")}
      actions={info ? <StatusDot tone={info.enabled ? "ok" : "idle"}>{info.enabled ? t("integrations.github.enabled") : t("integrations.github.disabled")}</StatusDot> : undefined}
    >
      {state.status === "loading" && <Skeleton rows={4} />}
      {state.status === "error" && <LoadError error={state.error} />}
      {info && (
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {GITHUB_FIELDS.map((f) => {
              const st = info.fields.find((x) => x.field === f);
              const label = t(`integrations.github.${f}` as "integrations.github.appId");
              return (
                <Field key={f} label={label} htmlFor={`gh-${f}`}>
                  <div className="flex flex-col gap-1">
                    {f === "privateKey" ? (
                      <textarea id={`gh-${f}`} className={`${textarea} min-h-20 font-mono text-xs`} value={values[f] ?? ""} placeholder={st?.configured ? t("integrations.github.placeholderKeep") : "-----BEGIN RSA PRIVATE KEY-----"} onChange={(e) => setValues({ ...values, [f]: e.target.value })} autoComplete="off" spellCheck={false} />
                    ) : (
                      <input
                        id={`gh-${f}`}
                        type={SECRET.has(f) ? "password" : "text"}
                        autoComplete="off"
                        className={`${input} font-mono`}
                        value={values[f] ?? ""}
                        placeholder={st?.configured ? (st.value ?? t("integrations.github.placeholderKeep")) : ""}
                        onChange={(e) => setValues({ ...values, [f]: e.target.value })}
                      />
                    )}
                    <span className="text-xs text-muted-foreground" data-testid={`gh-status-${f}`}>
                      {st?.configured ? `${t("integrations.github.configured")}${st.source === "env" ? ` · ${t("integrations.github.env")}` : ""}` : t("integrations.github.notConfigured")}
                    </span>
                  </div>
                </Field>
              );
            })}
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">{t("integrations.github.webhookUrl")}</dt>
            <dd className="break-all font-mono">{info.webhookUrl}</dd>
            <dt className="text-muted-foreground">{t("integrations.github.callbackUrl")}</dt>
            <dd className="break-all font-mono">{info.callbackUrl}</dd>
          </dl>
          <ErrorText error={error} />
          {saved && <p role="status" className="text-xs text-ok">{t("settings.saved")}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={button.primary} disabled={!dirty}>
              {t("integrations.github.save")}
            </button>
            {info.fields.some((f) => f.source === "database") && (
              <button type="button" className={button.secondary} onClick={() => setClearing(true)}>
                {t("integrations.github.clear")}
              </button>
            )}
          </div>
        </form>
      )}
      <ConfirmDialog
        open={clearing}
        message={t("integrations.github.clearConfirm")}
        confirmLabel={t("integrations.github.clear")}
        onCancel={() => setClearing(false)}
        onConfirm={async () => {
          setClearing(false);
          await api("DELETE", "/integrations/github-app");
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

  // 從個人設定的「前往外部整合設定 GitHub App」連過來（#github-app）。
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [state.status]);

  if (!allowed) {
    return (
      <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pb-6">
        <SettingsNav me={me} />
        <p className="text-sm text-muted-foreground">{t("error.forbidden", { permission: permissionLabel("system.integrations.manage") })}</p>
      </main>
    );
  }

  const connections = state.status === "ready" ? state.data.connections : [];

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pb-6">
      <SettingsNav me={me} />
      <SectionCard
        title={t("integrations.notifications")}
        actions={
          <button type="button" className={button.sm.primary} aria-label={t("integrations.addConnection")} title={t("integrations.addConnection")} onClick={() => setAdding(true)}>
            <G.add size={16} aria-hidden />
          </button>
        }
      >
        {state.status === "loading" && <Skeleton rows={3} />}
        {state.status === "error" && <LoadError error={state.error} />}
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

      <GithubApp />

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
    </main>
  );
}
