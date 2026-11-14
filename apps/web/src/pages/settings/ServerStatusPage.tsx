// 組織設定的伺服器狀態（SYS-2、ADR 0021）：磁碟、CPU、記憶體、GPU、溫度、降頻。每 5 秒更新。
import type { ReactNode } from "react";
import { LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { permissionLabel, t } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { type Device, useDevice } from "../../lib/device";
import { useApi, useInterval } from "../../lib/use-api";
import { SettingsNav } from "./SettingsNav";

interface Status {
  configured: boolean;
  fetchedAt: string;
  sources: { glances: boolean; pi: boolean };
  system: { hostname: string | null; os: string | null; model: string | null; uptimeSeconds: number | null };
  cpu: { percent: number; cores: number; perCore: number[]; load: [number, number, number] | null; freqMHz: number | null } | null;
  memory: { total: number; used: number; available: number; percent: number } | null;
  swap: { total: number; used: number; percent: number } | null;
  temperatures: { label: string; celsius: number; warning: number | null; critical: number | null }[];
  storage: { device: string; mount: string; type: string; total: number; used: number; free: number; percent: number }[];
  gpu: { tempC: number | null; clockMHz: number | null; memoryMB: number | null; coreVolts: number | null } | null;
  throttle: Record<"underVoltage" | "freqCapped" | "throttled" | "softTempLimit" | "underVoltageSinceBoot" | "freqCappedSinceBoot" | "throttledSinceBoot" | "softTempLimitSinceBoot", boolean> | null;
  fanRpm: number | null;
}

const REFRESH_MS = 5000;

function bytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function duration(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小時`;
  if (h > 0) return `${h} 小時 ${m} 分`;
  return `${m} 分`;
}

/** 使用率的語意色：80% 起警示，90% 起危險（顏色之外一定有數字）。 */
const tone = (pct: number) => (pct >= 90 ? "bg-danger" : pct >= 80 ? "bg-warn" : "bg-primary");
const tempTone = (c: number, warning: number | null, critical: number | null) => {
  if (critical !== null && c >= critical) return "text-danger";
  if (c >= (warning ?? 70)) return "text-warn";
  return "text-foreground";
};

function Meter({ pct, label }: { pct: number; label: string }) {
  const v = Math.max(0, Math.min(100, pct));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} className="h-1.5 w-full overflow-hidden rounded-full bg-border">
      <div className={`h-full rounded-full transition-[width] duration-300 ease-out ${tone(v)}`} style={{ width: `${v}%` }} />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm font-medium tabular-nums">{value}</span>
      {sub && <span className="text-xs text-muted-foreground tabular-nums">{sub}</span>}
    </div>
  );
}

function UsageRow({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm">{label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {detail}　<span className="font-medium text-foreground">{pct.toFixed(1)}%</span>
        </span>
      </div>
      <Meter pct={pct} label={label} />
    </div>
  );
}

const cols: Record<Device, string> = { phone: "grid-cols-1", tablet: "grid-cols-2", desktop: "grid-cols-3" };

export function ServerStatusPage({ me }: { me: Me }) {
  const allowed = me.permissions.includes("system.server.view");
  const { state, reload } = useApi<Status>(allowed ? "/server-status" : null);
  const { device } = useDevice();
  // 分頁在背景時不更新，省 Pi 的資源。
  useInterval(() => {
    if (!document.hidden) void reload();
  }, allowed ? REFRESH_MS : null);

  if (!allowed) {
    return (
      <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pb-6">
        <SettingsNav me={me} />
        <p className="text-sm text-muted-foreground">{t("error.forbidden", { permission: permissionLabel("system.server.view") })}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-4 pb-6">
      <SettingsNav me={me} />
      {state.status === "loading" && <Skeleton rows={6} height="h-24" />}
      {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} />}
      {state.status === "ready" && <Body s={state.data} device={device} />}
    </main>
  );
}

function Body({ s, device }: { s: Status; device: Device }) {
  const maxTemp = Math.max(...s.temperatures.map((x) => x.celsius), s.gpu?.tempC ?? -Infinity);
  const hot = s.temperatures.find((x) => x.celsius === maxTemp);
  const t1 = Number.isFinite(maxTemp) ? maxTemp : null;
  const anyFlag = s.throttle && Object.values(s.throttle).some(Boolean);

  return (
    <>
      {!s.configured && <p className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">{t("server.notConfigured")}</p>}
      {s.configured && !s.sources.glances && (
        <p role="alert" className="rounded-md border border-border bg-warn-soft p-3 text-sm text-warn">
          {t("server.glancesDown")}
        </p>
      )}

      <section className="flex flex-col gap-3 rounded-md border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-medium">{s.system.model ?? s.system.hostname ?? "—"}</h2>
            {s.system.os && <p className="truncate text-xs text-muted-foreground">{s.system.os}</p>}
          </div>
          <StatusDot tone={s.sources.glances ? "ok" : "danger"}>{t("server.updatedAt")}</StatusDot>
        </div>
        <div className={`grid gap-4 ${device === "phone" ? "grid-cols-2" : "grid-cols-4"}`}>
          <Stat label={t("server.cpu")} value={s.cpu ? `${s.cpu.percent.toFixed(1)}%` : "—"} sub={s.cpu ? t("server.cores", { count: s.cpu.cores }) : undefined} />
          <Stat label={t("server.memory")} value={s.memory ? `${s.memory.percent.toFixed(1)}%` : "—"} sub={s.memory ? `${bytes(s.memory.used)} / ${bytes(s.memory.total)}` : undefined} />
          <Stat
            label={t("server.temps")}
            value={t1 === null ? "—" : <span className={tempTone(t1, hot?.warning ?? null, hot?.critical ?? null)}>{t1.toFixed(1)}°C</span>}
            sub={s.fanRpm !== null ? `${t("server.fan")} ${s.fanRpm} RPM` : undefined}
          />
          <Stat label={t("server.uptime")} value={s.system.uptimeSeconds === null ? "—" : duration(s.system.uptimeSeconds)} />
        </div>
      </section>

      <div className={`grid items-start gap-4 ${cols[device]}`}>
        <SectionCard title={t("server.cpu")}>
          {s.cpu ? (
            <div className="flex flex-col gap-3">
              <UsageRow label={t("server.cpu")} pct={s.cpu.percent} detail={t("server.cores", { count: s.cpu.cores })} />
              {s.cpu.perCore.length > 1 && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {s.cpu.perCore.map((p, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="w-5 shrink-0 text-xs text-muted-foreground tabular-nums">{i}</span>
                      <Meter pct={p} label={`CPU ${i}`} />
                      <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{Math.round(p)}%</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                {s.cpu.load && <Stat label={t("server.load")} value={s.cpu.load.map((l) => l.toFixed(2)).join(" / ")} />}
                {s.cpu.freqMHz !== null && <Stat label={t("server.freq")} value={`${s.cpu.freqMHz} MHz`} />}
              </div>
            </div>
          ) : (
            <Empty />
          )}
        </SectionCard>

        <SectionCard title={t("server.memory")}>
          {s.memory ? (
            <div className="flex flex-col gap-3">
              <UsageRow label="RAM" pct={s.memory.percent} detail={`${bytes(s.memory.used)} / ${bytes(s.memory.total)}`} />
              {s.swap && <UsageRow label={t("server.swap")} pct={s.swap.percent} detail={`${bytes(s.swap.used)} / ${bytes(s.swap.total)}`} />}
              <Stat label={t("server.free")} value={bytes(s.memory.available)} />
            </div>
          ) : (
            <Empty />
          )}
        </SectionCard>

        <SectionCard title={t("server.gpu")}>
          {s.gpu ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Stat label={t("server.gpuTemp")} value={s.gpu.tempC === null ? "—" : `${s.gpu.tempC.toFixed(1)}°C`} />
                <Stat label={t("server.gpuClock")} value={s.gpu.clockMHz === null ? "—" : `${s.gpu.clockMHz} MHz`} />
                <Stat label={t("server.gpuMem")} value={s.gpu.memoryMB === null ? "—" : `${s.gpu.memoryMB} MB`} />
                <Stat label={t("server.coreVolts")} value={s.gpu.coreVolts === null ? "—" : `${s.gpu.coreVolts.toFixed(3)} V`} />
              </div>
              <p className="text-xs text-muted-foreground">{t("server.gpuNote")}</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("server.piMissing")}</p>
          )}
        </SectionCard>
      </div>

      <div className={`grid items-start gap-4 ${device === "desktop" ? "grid-cols-3" : "grid-cols-1"}`}>
        <div className={device === "desktop" ? "col-span-2" : ""}>
          <SectionCard title={t("server.storage")}>
            {s.storage.length === 0 ? (
              <Empty text={t("server.noStorage")} />
            ) : (
              <ul className="flex flex-col">
                {s.storage.map((f) => (
                  <li key={f.device + f.mount} className="flex flex-col gap-1.5 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="min-w-0 truncate text-sm font-medium">{f.mount}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {t("server.used")} {bytes(f.used)} / {t("server.total")} {bytes(f.total)}　<span className="font-medium text-foreground">{f.percent.toFixed(1)}%</span>
                      </span>
                    </div>
                    <Meter pct={f.percent} label={f.mount} />
                    <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                      <span className="min-w-0 truncate">
                        {f.device} · {f.type}
                      </span>
                      <span className="tabular-nums">
                        {t("server.free")} {bytes(f.free)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        <div className="flex flex-col gap-4">
          <SectionCard title={t("server.temps")}>
            {s.temperatures.length === 0 && s.fanRpm === null ? (
              <Empty text={t("server.noTemps")} />
            ) : (
              <ul className="flex flex-col gap-2">
                {s.temperatures.map((x) => (
                  <li key={x.label} className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-muted-foreground">{x.label}</span>
                    <span className={`font-medium tabular-nums ${tempTone(x.celsius, x.warning, x.critical)}`}>{x.celsius.toFixed(1)}°C</span>
                  </li>
                ))}
                {s.fanRpm !== null && (
                  <li className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">{t("server.fan")}</span>
                    <span className="font-medium tabular-nums">{s.fanRpm} RPM</span>
                  </li>
                )}
              </ul>
            )}
          </SectionCard>

          {s.throttle && (
            <SectionCard title={t("server.power")}>
              {!anyFlag ? (
                <StatusDot tone="ok">{t("server.powerOk")}</StatusDot>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {(
                    [
                      ["underVoltage", "server.underVoltage"],
                      ["freqCapped", "server.freqCapped"],
                      ["throttled", "server.throttled"],
                      ["softTempLimit", "server.softTemp"],
                    ] as const
                  ).map(([key, label]) => {
                    const now = s.throttle![key];
                    const past = s.throttle![`${key}SinceBoot`];
                    if (!now && !past) return null;
                    return (
                      <li key={key} className="flex items-center justify-between gap-2 text-sm">
                        <span>{t(label)}</span>
                        <StatusDot tone={now ? "danger" : "warn"}>{now ? t("server.nowFlag") : t("server.sinceBoot")}</StatusDot>
                      </li>
                    );
                  })}
                </ul>
              )}
              {anyFlag && s.throttle.underVoltageSinceBoot && <p className="text-xs text-muted-foreground">{t("server.powerHint")}</p>}
            </SectionCard>
          )}
        </div>
      </div>

    </>
  );
}

function Empty({ text }: { text?: string }) {
  return <p className="text-sm text-muted-foreground">{text ?? "—"}</p>;
}
