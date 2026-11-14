// 設定：通知連線（Discord、Slack、Zulip）、Google 整合、知識庫設定（SYS-1、NTF-3、CAL-2、KB-3）。
import { useState } from "react";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button, input, select } from "../../components/app/styles";
import { ErrorText, Field, LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { permissionLabel, t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { useSearch } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import { SettingsNav } from "./SettingsNav";

interface Connection {
  id: string;
  provider: "discord" | "slack" | "zulip" | "google";
  name: string;
  target: { siteUrl: string; stream: string; topic: string } | null;
  status: "connected" | "error";
  lastError: string | null;
  calendar: { kind: string } | null;
}

export function IntegrationsPage({ me }: { me: Me }) {
  const allowed = me.permissions.includes("system.integrations.manage");
  const { state, reload } = useApi<{ connections: Connection[] }>(allowed ? "/integrations" : null);
  const kb = useApi<{ maxEditors: number }>("/kb/settings");
  const search = useSearch();
  const [form, setForm] = useState({ provider: "discord", name: "", webhookUrl: "" });
  const [error, setError] = useState<ApiError | null>(null);
  const [tested, setTested] = useState<string | null>(null);
  const [testFailed, setTestFailed] = useState<{ id: string; error: ApiError } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Connection | null>(null);
  const [maxEditors, setMaxEditors] = useState<string>("");
  const [zform, setZform] = useState({ name: "", siteUrl: "", botEmail: "", apiKey: "", stream: "", topic: "SuperGrid" });
  const [zerror, setZerror] = useState<(ApiError & { field?: string }) | null>(null);
  const [zbusy, setZbusy] = useState(false);

  if (!allowed) {
    return (
      <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pb-6">
        <SettingsNav me={me} />
        <p className="text-sm text-muted-foreground">{t("error.forbidden", { permission: permissionLabel("system.integrations.manage") })}</p>
      </main>
    );
  }

  const google = state.status === "ready" ? state.data.connections.find((c) => c.provider === "google") : undefined;
  const hooks = state.status === "ready" ? state.data.connections.filter((c) => c.provider === "discord" || c.provider === "slack") : [];
  const zulips = state.status === "ready" ? state.data.connections.filter((c) => c.provider === "zulip") : [];
  const providerLabel = { discord: "Discord", slack: "Slack", zulip: "Zulip", google: "Google" } as const;
  const renderRows = (items: Connection[]) =>
    items.length > 0 && (
        <ul className="flex flex-col">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 border-b border-border py-2 last:border-b-0">
              <span className="w-16 text-xs font-medium">{c.provider === "discord" ? "Discord" : "Slack"}</span>
              <span className="text-sm">{c.name}</span>
              <StatusDot tone={c.status === "connected" ? "ok" : "danger"}>{t(`integrations.status.${c.status}`)}</StatusDot>
              {c.lastError && <span className="text-xs text-danger">{c.lastError}</span>}
              {tested === c.id && (
                <span role="status" className="text-xs text-ok">
                  {t("integrations.testOk")}
                </span>
              )}
              {testFailed?.id === c.id && <ErrorText error={testFailed.error} />}
              <span className="flex-1" />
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
            </li>
          ))}
        </ul>
    );

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pb-6">
      <SettingsNav me={me} />
      {state.status === "loading" && <Skeleton rows={6} />}
      {state.status === "error" && <LoadError error={state.error} />}
      {state.status === "ready" && (
        <>
          <SectionCard title={t("integrations.webhooks")}>
            {renderRows(hooks)}
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                const res = await api("POST", "/integrations/webhooks", form);
                if (!res.ok) return setError(res.error);
                setForm({ ...form, name: "", webhookUrl: "" });
                await reload();
              }}
            >
              <Field label={t("integrations.provider")} htmlFor="ig-provider">
                <select id="ig-provider" className={select} value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
                  <option value="discord">Discord</option>
                  <option value="slack">Slack</option>
                </select>
              </Field>
              <Field label={t("integrations.channelName")} htmlFor="ig-name">
                <input id="ig-name" className={`${input} w-40`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={100} />
              </Field>
              <div className="min-w-64 flex-1">
                <Field label={t("integrations.webhookUrl")} htmlFor="ig-url">
                  <input id="ig-url" type="url" className={`${input} font-mono`} value={form.webhookUrl} onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} required />
                </Field>
              </div>
              <button type="submit" className={button.sm.secondary}>
                {t("integrations.add")}
              </button>
            </form>
            <ErrorText error={error} />
          </SectionCard>

          <SectionCard title="Zulip">
            {renderRows(zulips)}
            <form
              className="grid gap-2 sm:grid-cols-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setZerror(null);
                setZbusy(true);
                const res = await api("POST", "/integrations/zulip", zform);
                setZbusy(false);
                if (!res.ok) return setZerror(res.error);
                setZform({ ...zform, name: "", apiKey: "" });
                await reload();
              }}
            >
              <Field label={t("integrations.zulip.name")} htmlFor="zl-name">
                <input id="zl-name" className={input} value={zform.name} onChange={(e) => setZform({ ...zform, name: e.target.value })} required maxLength={100} />
              </Field>
              <Field label={t("integrations.zulip.siteUrl")} htmlFor="zl-site">
                <input id="zl-site" type="url" placeholder="https://" className={`${input} font-mono`} value={zform.siteUrl} onChange={(e) => setZform({ ...zform, siteUrl: e.target.value })} required />
              </Field>
              <Field label={t("integrations.zulip.botEmail")} htmlFor="zl-email">
                <input id="zl-email" type="email" autoComplete="off" className={`${input} font-mono`} value={zform.botEmail} onChange={(e) => setZform({ ...zform, botEmail: e.target.value })} required />
              </Field>
              <Field label={t("integrations.zulip.apiKey")} htmlFor="zl-key">
                <input id="zl-key" type="password" autoComplete="off" className={`${input} font-mono`} value={zform.apiKey} onChange={(e) => setZform({ ...zform, apiKey: e.target.value })} required minLength={8} />
              </Field>
              <Field label={t("integrations.zulip.stream")} htmlFor="zl-stream">
                <input id="zl-stream" className={input} value={zform.stream} onChange={(e) => setZform({ ...zform, stream: e.target.value })} required maxLength={60} />
              </Field>
              <Field label={t("integrations.zulip.topic")} htmlFor="zl-topic">
                <input id="zl-topic" className={input} value={zform.topic} onChange={(e) => setZform({ ...zform, topic: e.target.value })} required maxLength={60} />
              </Field>
              <div className="sm:col-span-2">
                <button type="submit" className={button.sm.secondary} disabled={zbusy}>
                  {t("integrations.add")}
                </button>
              </div>
            </form>
            <ErrorText error={zerror} />
          </SectionCard>

          <SectionCard title={t("integrations.google")}>
            {search.get("google") === "error" && (
              <p role="alert" className="text-xs text-danger">
                {t("integrations.googleError")}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {google && (
                <>
                  <span className="text-sm">{google.name}</span>
                  <StatusDot tone={google.status === "connected" ? "ok" : "danger"}>{t(`integrations.status.${google.status}`)}</StatusDot>
                  {google.lastError && <span className="text-xs text-danger">{google.lastError}</span>}
                </>
              )}
              <a href="/api/integrations/google/connect" className={google ? button.secondary : button.primary}>
                {google ? t("integrations.googleReconnect") : t("integrations.googleConnect")}
              </a>
            </div>
          </SectionCard>

          <SectionCard title={t("integrations.kb")}>
            <form
              className="flex items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await api("PUT", "/kb/settings", { maxEditors: Number(maxEditors) });
                if (!res.ok) return setError(res.error);
                await kb.reload();
                setMaxEditors("");
              }}
            >
              <Field label={t("integrations.maxEditors")} htmlFor="kb-max">
                <input
                  id="kb-max"
                  type="number"
                  min={1}
                  max={100}
                  className={`${input} w-28 tabular-nums`}
                  value={maxEditors || (kb.state.status === "ready" ? String(kb.state.data.maxEditors) : "")}
                  onChange={(e) => setMaxEditors(e.target.value)}
                />
              </Field>
              {maxEditors && (
                <button type="submit" className={button.secondary}>
                  {t("task.save")}
                </button>
              )}
            </form>
          </SectionCard>
        </>
      )}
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
