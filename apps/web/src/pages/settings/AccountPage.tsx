// 個人設定：顯示、安裝為應用程式、登入的裝置（AUTH-8）、Google 日曆（CAL-2）、GitHub 帳號（OVR-2）與主題。
import { Input } from "@/components/ui/input";
import { ScrollStrip } from "../../components/app/ScrollStrip";
import { useState } from "react";
import { EmptyState } from "../../components/app/StateView";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { deviceGlyph, G } from "../../components/app/glyphs";
import { Segmented } from "../../components/app/Segmented";
import { Select } from "../../components/app/Select";
import { button } from "../../components/app/styles";
import { Drawer, ErrorText, Field, SectionCard, StatusDot } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { authClient, linkGoogleCalendar, type Me } from "../../lib/auth-client";
import { type DisplayMode, setDisplayMode, useDevice } from "../../lib/device";
import { formatFullDate, formatRelative } from "../../lib/format";
import { clearAppData, promptInstall, usePwa } from "../../lib/pwa";
import { useSearch } from "../../lib/router";
import { type Theme, useTheme } from "../../lib/theme";
import { DEFAULT_PREFS, type StartPage, type TextSize, setPref, usePrefs } from "../../lib/prefs";
import { useApi } from "../../lib/use-api";
import { SettingRow, Switch } from "../../components/app/Switch";
import { SettingsPage } from "./SettingsNav";

interface DeviceInfo {
  id: string;
  type: "phone" | "tablet" | "desktop";
  os: string;
  browser: string;
  defaultName: string;
  customName: string | null;
  name: string;
  rawName: string;
  ip: string | null;
  location: string | null;
  createdAt: string;
  lastActiveAt: string;
  current: boolean;
  /** 同一台電腦（同作業系統與 IP）上其他瀏覽器的名稱；登出與改名套用到整組。 */
  otherBrowsers: string[];
  /** 這個裝置現在有沒有登入；登出的裝置保留在列表（名稱記得），可以自行移除。 */
  signedIn: boolean;
}

const time = (value: string) => {
  const d = new Date(value);
  return `${formatFullDate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function DeviceDetail({ device, onClose, onChanged }: { device: DeviceInfo; onClose: () => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(device.customName ?? "");
  const [error, setError] = useState<ApiError | null>(null);
  const [confirm, setConfirm] = useState(false);
  const Icon = deviceGlyph(device.type);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Icon size={20} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate text-sm font-medium">{device.name}</span>
        {device.current && <StatusDot tone="ok">{t("account.device.current")}</StatusDot>}
      </div>
      <form
        className="flex flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const res = await api("PATCH", `/me/devices/${device.id}`, { name: name.trim() || null });
          if (!res.ok) return setError(res.error);
          await onChanged();
        }}
      >
        <Field label={t("account.device.name")} htmlFor="device-name">
          <Input id="device-name" value={name} maxLength={60} placeholder={t("account.device.namePlaceholder", { name: device.defaultName })} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div>
          <button type="submit" className={button.secondary} disabled={(device.customName ?? "") === name.trim()}>
            {t("account.device.rename")}
          </button>
        </div>
      </form>
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t("account.device.rawName")}</dt>
        <dd className="break-all font-mono text-xs" data-testid="device-raw-name">{device.rawName || "–"}</dd>
        <dt className="text-muted-foreground">{t("account.device.system")}</dt>
        <dd>{device.os}</dd>
        <dt className="text-muted-foreground">{t("account.device.browser")}</dt>
        <dd>{device.browser}</dd>
        {device.otherBrowsers.length > 0 && (
          <>
            <dt className="text-muted-foreground">{t("account.device.browsers")}</dt>
            <dd data-testid="device-others">{device.otherBrowsers.join("、")}</dd>
          </>
        )}
        <dt className="text-muted-foreground">{t("account.device.location")}</dt>
        <dd className="text-xs">{device.location ?? "–"}</dd>
        <dt className="text-muted-foreground">{t("account.device.ip")}</dt>
        <dd className="font-mono text-xs tabular-nums">{device.ip ?? "–"}</dd>
        <dt className="text-muted-foreground">{t("account.device.loggedInAt")}</dt>
        <dd className="tabular-nums">{time(device.createdAt)}</dd>
        <dt className="text-muted-foreground">{t("account.device.lastActiveAt")}</dt>
        <dd className="tabular-nums">{device.current ? t("account.device.online") : `${time(device.lastActiveAt)}（${formatRelative(device.lastActiveAt)}）`}</dd>
      </dl>
      <ErrorText error={error} />
      <div>
        <button type="button" className={button.danger} onClick={() => setConfirm(true)}>
          <G.logout size={16} aria-hidden />
          {t("account.device.revoke")}
        </button>
      </div>
      <ConfirmDialog
        open={confirm}
        message={device.current ? t("account.device.revokeCurrent") : device.otherBrowsers.length ? t("account.device.revokeGroup", { name: device.name, browsers: device.otherBrowsers.join("、") }) : t("account.device.revokeConfirm", { name: device.name })}
        confirmLabel={t("account.device.revoke")}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          const res = await api("DELETE", `/me/devices/${device.id}`);
          if (!res.ok) return setError(res.error);
          if (device.current) return void window.location.assign("/login");
          onClose();
          await onChanged();
        }}
      />
    </div>
  );
}

function Devices() {
  const { isPhone } = useDevice();
  const { state, reload } = useApi<{ devices: DeviceInfo[] }>("/me/devices");
  const [open, setOpen] = useState<string | null>(null);
  const devices = state.status === "ready" ? state.data.devices : [];
  const selected = devices.find((d) => d.id === open) ?? null;
  return (
    <SectionCard title={t("account.devices")}>
      {state.status === "ready" && devices.length === 0 && <EmptyState>{t("account.devices.empty")}</EmptyState>}
      <ul className="flex flex-col">
        {devices.map((d) => {
          const Icon = deviceGlyph(d.type);
          return (
            <li key={d.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                onClick={() => setOpen(d.id)}
                aria-label={t("account.device.detail", { name: d.name })}
                className="flex min-h-14 w-full items-center gap-3 rounded-md px-1 py-2 text-left hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Icon size={20} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{d.name}</span>
                    {d.current && <StatusDot tone="ok">{t("account.device.current")}</StatusDot>}
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {!isPhone && <span className="tabular-nums">{t("account.device.loggedIn", { date: formatFullDate(d.createdAt) })}</span>}
                    <span className="tabular-nums">{d.current ? t("account.device.online") : t("account.device.lastActive", { time: formatRelative(d.lastActiveAt) })}</span>
                    {!isPhone && d.otherBrowsers.length > 0 && <span>{t("account.device.others", { browsers: d.otherBrowsers.join("、") })}</span>}
                    {!isPhone && (d.location ? <span>{d.location}</span> : d.ip ? <span className="font-mono tabular-nums">{d.ip}</span> : null)}
                  </span>
                </span>
                <G.chevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
      <Drawer open={Boolean(selected)} title={selected?.name ?? ""} onClose={() => setOpen(null)}>
        {selected && <DeviceDetail key={selected.id} device={selected} onClose={() => setOpen(null)} onChanged={reload} />}
      </Drawer>
    </SectionCard>
  );
}

function Install() {
  const pwa = usePwa();
  const [error, setError] = useState(false);
  const [cleared, setCleared] = useState(false);
  // 已安裝：只留狀態與解除安裝，說明文字都不需要。
  if (pwa.installed) {
    return (
      <SectionCard title={t("account.install")}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusDot tone="ok">{t("account.install.installed")}</StatusDot>
          <button type="button" className={button.secondary} onClick={() => void clearAppData().then(() => setCleared(true))}>
            <G.remove size={16} aria-hidden />
            {t("account.install.uninstall")}
          </button>
        </div>
        {cleared && <p role="status" className="text-xs text-muted-foreground">{t("account.install.uninstallHint")}</p>}
      </SectionCard>
    );
  }
  return (
    <SectionCard title={t("account.install")}>
      <div className="flex flex-wrap items-center gap-2">
        {pwa.canInstall ? (
          <button type="button" className={button.primary} onClick={() => void promptInstall().catch(() => setError(true))}>
            {t("account.install.button")}
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">{t("account.install.unsupported")}</span>
        )}
        {error && <span role="alert" className="text-xs text-danger">{t("account.install.https")}</span>}
      </div>
      <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
        <li className="flex items-start gap-2">
          <G.desktop size={16} strokeWidth={1.5} aria-hidden className="mt-0.5 shrink-0" />
          {t("account.install.desktop")}
        </li>
        <li className="flex items-start gap-2">
          <G.tablet size={16} strokeWidth={1.5} aria-hidden className="mt-0.5 shrink-0" />
          {t("account.install.ios")}
        </li>
        <li className="flex items-start gap-2">
          <G.phone size={16} strokeWidth={1.5} aria-hidden className="mt-0.5 shrink-0" />
          {t("account.install.android")}
        </li>
      </ul>
    </SectionCard>
  );
}

function GoogleCalendar() {
  const { state } = useApi<{ hasGoogle: boolean; linked: boolean; email: string; failed: number }>("/me/calendar");
  const search = useSearch();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(false);
  if (state.status !== "ready") return null;
  const c = state.data;
  // 走 linkSocial 追加日曆權限（ADR 0025）；重新登入不會更新已存的授權範圍。
  async function link() {
    setStarting(true);
    setStartError(false);
    try {
      const res = await linkGoogleCalendar(c.email);
      if (res?.error) throw new Error(res.error.message);
    } catch {
      setStartError(true);
      setStarting(false);
    }
  }
  return (
    <SectionCard title={t("account.calendar")}>
      {(search.get("calendar") === "error" || startError) && (
        <p role="alert" className="text-xs text-danger">
          {t("account.calendar.error")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!c.hasGoogle ? (
          <span className="text-sm text-muted-foreground">{t("account.calendar.noGoogle")}</span>
        ) : (
          <>
            <StatusDot tone={c.linked && c.failed === 0 ? "ok" : c.linked ? "warn" : "danger"}>
              {c.linked ? t("account.calendar.linked", { email: c.email }) : t("account.calendar.notLinked")}
            </StatusDot>
            {c.failed > 0 && <span className="text-xs text-danger">{t("account.calendar.failed", { count: c.failed })}</span>}
            <button type="button" className={c.linked && c.failed === 0 ? button.secondary : button.primary} disabled={starting} onClick={() => void link()}>
              <G.sync size={16} aria-hidden />
              {c.linked ? t("account.calendar.relink") : t("account.calendar.link")}
            </button>
          </>
        )}
      </div>
    </SectionCard>
  );
}

function Preferences() {
  const prefs = usePrefs();
  const startPages: { value: StartPage; label: string }[] = [
    { value: "/", label: t("nav.home") },
    { value: "/projects", label: t("nav.projects") },
    { value: "/kb", label: t("nav.kb") },
    { value: "/calendar", label: t("nav.calendar") },
    { value: "/inbox", label: t("nav.inbox") },
  ];
  return (
    <SectionCard
      title={t("account.prefs")}
      actions={
        <button type="button" className={button.sm.secondary} onClick={() => (Object.keys(DEFAULT_PREFS) as (keyof typeof DEFAULT_PREFS)[]).forEach((k) => setPref(k, DEFAULT_PREFS[k] as never))}>
          {t("account.prefs.reset")}
        </button>
      }
    >
      <SettingRow label={t("account.prefs.rememberFilters")} hint={t("account.prefs.rememberFilters.hint")}>
        <Switch checked={prefs.rememberFilters} onChange={(v) => setPref("rememberFilters", v)} label={t("account.prefs.rememberFilters")} />
      </SettingRow>
      <SettingRow label={t("account.prefs.sidebarProjectsOpen")} hint={t("account.prefs.sidebarProjectsOpen.hint")}>
        <Switch checked={prefs.sidebarProjectsOpen} onChange={(v) => setPref("sidebarProjectsOpen", v)} label={t("account.prefs.sidebarProjectsOpen")} />
      </SettingRow>
      <SettingRow label={t("account.prefs.sidebarPinned")} hint={t("account.prefs.sidebarPinned.hint")}>
        <Switch checked={prefs.sidebarPinned} onChange={(v) => setPref("sidebarPinned", v)} label={t("account.prefs.sidebarPinned")} />
      </SettingRow>
      <SettingRow label={t("account.prefs.reduceMotion")} hint={t("account.prefs.reduceMotion.hint")}>
        <Switch checked={prefs.reduceMotion} onChange={(v) => setPref("reduceMotion", v)} label={t("account.prefs.reduceMotion")} />
      </SettingRow>
      <SettingRow label={t("account.prefs.weekStart")} hint={t("account.prefs.weekStart.hint")}>
        <Segmented
          label={t("account.prefs.weekStart")}
          value={String(prefs.weekStart)}
          onChange={(v: string) => setPref("weekStart", Number(v) as 0 | 1)}
          options={[
            { value: "1", label: t("account.prefs.weekStart.mon") },
            { value: "0", label: t("account.prefs.weekStart.sun") },
          ]}
        />
      </SettingRow>
      <SettingRow label={t("account.prefs.textSize")}>
        <Segmented
          label={t("account.prefs.textSize")}
          value={prefs.textSize}
          onChange={(v: TextSize) => setPref("textSize", v)}
          options={[
            { value: "small", label: t("account.prefs.textSize.small") },
            { value: "default", label: t("account.prefs.textSize.default") },
            { value: "large", label: t("account.prefs.textSize.large") },
          ]}
        />
      </SettingRow>
      <SettingRow label={t("account.prefs.sidebarProjectCount")} hint={t("account.prefs.sidebarProjectCount.hint")}>
        <Select value={String(prefs.sidebarProjectCount)} onChange={(e) => setPref("sidebarProjectCount", Number(e.target.value) as 4 | 8 | 12)} aria-label={t("account.prefs.sidebarProjectCount")} className="w-40">
          {[4, 8, 12].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow label={t("account.prefs.startPage")} hint={t("account.prefs.startPage.hint")}>
        <Select value={prefs.startPage} onChange={(e) => setPref("startPage", e.target.value as StartPage)} aria-label={t("account.prefs.startPage")} className="w-40">
          {startPages.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </SettingRow>
    </SectionCard>
  );
}

export function AccountPage({ me }: { me: Me }) {
  const { state, reload } = useApi<{ githubLogin: string | null; githubAvailable: boolean }>("/me/github");
  const search = useSearch();
  const [error, setError] = useState<ApiError | null>(null);
  const [theme, setTheme] = useTheme();
  const { mode, detected } = useDevice();
  const status = search.get("github");
  const deviceName = { phone: t("display.phone"), tablet: t("display.tablet"), desktop: t("display.desktop") }[detected];

  return (
    <SettingsPage me={me}>
      <SectionCard title={t("account.display")} actions={mode === "auto" ? <span className="text-xs text-muted-foreground" data-testid="auto-detected">{t("account.display.detected", { device: deviceName })}</span> : undefined}>
        <ScrollStrip active={mode}>
          <Segmented
            label={t("account.display")}
            value={mode}
            onChange={(v: DisplayMode) => setDisplayMode(v)}
            options={[
              { value: "auto", label: t("display.auto") },
              { value: "phone", label: t("display.phone") },
              { value: "tablet", label: t("display.tablet") },
              { value: "desktop", label: t("display.desktop") },
            ]}
          />
        </ScrollStrip>
      </SectionCard>
      <Install />
      <Devices />
      <GoogleCalendar />
      <SectionCard title={t("account.github")}>
        {status === "taken" && <p role="alert" className="text-xs text-danger">{t("account.githubTaken")}</p>}
        {status === "error" && <p role="alert" className="text-xs text-danger">{t("account.githubError")}</p>}
        {state.status === "ready" && (
          <div className="flex flex-wrap items-center gap-2">
            {state.data.githubLogin ? (
              <>
                <span className="text-sm">{t("account.githubLinked", { login: state.data.githubLogin })}</span>
                <button
                  type="button"
                  className={button.secondary}
                  onClick={async () => {
                    const res = await api("DELETE", "/me/github");
                    if (!res.ok) return setError(res.error);
                    await reload();
                  }}
                >
                  {t("account.githubDisconnect")}
                </button>
              </>
            ) : state.data.githubAvailable ? (
              <a href="/api/me/github/connect" className={button.primary}>
                {t("account.githubConnect")}
              </a>
            ) : (
              <span className="text-xs text-muted-foreground">{t("error.github_unavailable")}</span>
            )}
          </div>
        )}
        <ErrorText error={error} />
      </SectionCard>
      <SectionCard title={t("account.theme")}>
        <Segmented
          label={t("account.theme")}
          value={theme}
          onChange={(v: Theme) => setTheme(v)}
          options={[
            { value: "system", label: t("account.theme.system") },
            { value: "light", label: t("account.theme.light") },
            { value: "dark", label: t("account.theme.dark") },
          ]}
        />
      </SectionCard>
      <Preferences />
      <SectionCard title={me.name}>
        <div>
          <button
            type="button"
            className={button.secondary}
            onClick={async () => {
              await authClient.signOut();
              window.location.assign("/login");
            }}
          >
            <G.logout size={16} aria-hidden />
            {t("account.signOut")}
          </button>
        </div>
      </SectionCard>
    </SettingsPage>
  );
}
