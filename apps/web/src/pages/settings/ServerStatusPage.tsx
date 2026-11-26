// 組織設定的伺服器狀態（SYS-2、ADR 0021）：工作管理員風格。分類頁籤（總覽、CPU、記憶體、磁碟、網路、GPU、散熱、系統資訊），
// 前端保留近 60 筆取樣畫即時折線圖；資料一律經 API 轉發 Glances（前端不直連）。每 3 秒更新，分頁在背景時暫停。
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Forbidden } from "../../components/app/StateView";
import { type ChartSeries, LineChart } from "../../components/app/LineChart";
import { PageBar } from "../../components/app/PageBar";
import { LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { Tabs } from "../../components/app/Tabs";
import { t, tx } from "../../i18n";
import type { Me } from "../../lib/auth-client";
import { useDevice } from "../../lib/device";
import { formatRelative } from "../../lib/format";
import { useApi, useInterval } from "../../lib/use-api";
import { FanControl } from "./FanControl";
import { SettingsPage } from "./SettingsNav";

interface Build {
  running: { version: string | null; commit: string | null; builtAt: string | null };
  latest: { status: string; conclusion: string | null; commit: string; createdAt: string; url: string | null } | null;
  isLatest: boolean | null;
  update: { state: string; message: string | null; checkedAt: string | null; updatedAt: string | null } | null;
}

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
  power: {
    ext5vV: number | null;
    rails: { name: string; volts: number | null; amps: number | null; watts: number | null }[];
    totalWatts: number | null;
    pmicTempC: number | null;
    psuMaxCurrentMa: number | null;
    usbCurrentLimitMa: number | null;
  } | null;
  fanRpm: number | null;
  network: { interfaces: { name: string; isUp: boolean; speedMbps: number | null; rxBps: number; txBps: number; rxTotal: number; txTotal: number }[]; rxBps: number; txBps: number } | null;
  diskIo: { disks: { name: string; readBps: number; writeBps: number }[]; readBps: number; writeBps: number } | null;
  build: Build | null;
}

/** 一次取樣：圖表的緩衝。 */
interface Sample {
  cpu: number | null;
  perCore: number[];
  mem: number | null;
  swap: number | null;
  temp: number | null;
  gpuTemp: number | null;
  rx: number | null;
  tx: number | null;
  read: number | null;
  write: number | null;
  ext5v: number | null;
  watts: number | null;
}

const REFRESH_MS = 3000;
export const HISTORY = 60;

const TABS = ["overview", "cpu", "memory", "disk", "network", "gpu", "cooling", "power", "info"] as const;
type Tab = (typeof TABS)[number];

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
const rate = (n: number) => `${bytes(n)}/s`;
const pct = (n: number) => `${Math.round(n)}%`;

function duration(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小時`;
  if (h > 0) return `${h} 小時 ${m} 分`;
  return `${m} 分`;
}

/** 使用率的語意色：80% 起警示，90% 起危險（顏色之外一定有數字）。 */
const tone = (p: number) => (p >= 90 ? "bg-danger" : p >= 80 ? "bg-warn" : "bg-primary");
const tempTone = (c: number, warning: number | null, critical: number | null) => {
  if (critical !== null && c >= critical) return "text-danger";
  if (c >= (warning ?? 70)) return "text-warn";
  return "text-foreground";
};

function toSample(s: Status): Sample {
  const temps = [...s.temperatures.map((x) => x.celsius), ...(s.gpu?.tempC != null ? [s.gpu.tempC] : [])];
  return {
    cpu: s.cpu?.percent ?? null,
    perCore: s.cpu?.perCore ?? [],
    mem: s.memory?.percent ?? null,
    swap: s.swap?.percent ?? null,
    temp: temps.length ? Math.max(...temps) : null,
    gpuTemp: s.gpu?.tempC ?? null,
    rx: s.network?.rxBps ?? null,
    tx: s.network?.txBps ?? null,
    read: s.diskIo?.readBps ?? null,
    write: s.diskIo?.writeBps ?? null,
    ext5v: s.power?.ext5vV ?? null,
    watts: s.power?.totalWatts ?? null,
  };
}

function Meter({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} className="h-1.5 w-full overflow-hidden rounded-full bg-border">
      <div className={`h-full rounded-full ${tone(v)}`} style={{ width: `${v}%` }} />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="truncate text-sm font-medium tabular-nums">{value}</span>
      {sub && <span className="truncate text-xs text-muted-foreground tabular-nums">{sub}</span>}
    </div>
  );
}

function UsageRow({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-sm">{label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {detail}　<span className="font-medium text-foreground">{value.toFixed(1)}%</span>
        </span>
      </div>
      <Meter value={value} label={label} />
    </div>
  );
}

function Empty({ text }: { text?: string }) {
  return <p className="text-sm text-muted-foreground">{text ?? "—"}</p>;
}

const col = (history: Sample[], pick: (s: Sample) => number | null) => history.map(pick);
const windowNote = () => t("server.chart.window", { count: HISTORY, seconds: REFRESH_MS / 1000 });

function Chart({ history, label, series, format, max, min }: { history: Sample[]; label: string; series: { label: string; pick: (s: Sample) => number | null; color: string; area?: boolean }[]; format: (v: number) => string; max?: number; min?: number }) {
  const data: ChartSeries[] = series.map((s) => ({ label: s.label, values: col(history, s.pick), color: s.color, area: s.area }));
  return (
    <div className="flex flex-col gap-1">
      <LineChart label={label} series={data} capacity={HISTORY} format={format} max={max} min={min} />
      <p className="pl-14 text-2xs text-muted-foreground">{windowNote()}</p>
    </div>
  );
}

function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return <Tabs label={t("server.tabs")} value={tab} onChange={onChange} items={TABS.map((k) => ({ value: k, label: tx(`server.tab.${k}`), id: `server-tab-${k}`, controls: "server-panel" }))} />;
}

export function ServerStatusPage({ me }: { me: Me }) {
  const allowed = me.permissions.includes("system.server.view");
  const { state, reload } = useApi<Status>(allowed ? "/server-status" : null);
  const [tab, setTab] = useState<Tab>("overview");
  const [history, setHistory] = useState<Sample[]>([]);
  const lastAt = useRef<string | null>(null);
  // 分頁在背景時不更新，省 Pi 的資源。
  useInterval(() => {
    if (!document.hidden) void reload();
  }, allowed ? REFRESH_MS : null);

  const data = state.status === "ready" ? state.data : null;
  useEffect(() => {
    if (!data || data.fetchedAt === lastAt.current) return;
    lastAt.current = data.fetchedAt;
    setHistory((h) => [...h, toSample(data)].slice(-HISTORY));
  }, [data]);

  if (!allowed) {
    return (
      <SettingsPage me={me}>
        <Forbidden permission="system.server.view" />
      </SettingsPage>
    );
  }

  return (
    <SettingsPage me={me}>
      <PageBar secondary frozen bare className="md:mx-0! md:px-0!">
        <TabBar tab={tab} onChange={setTab} />
      </PageBar>
      <div id="server-panel" role="tabpanel" aria-labelledby={`server-tab-${tab}`} className="@container flex flex-col gap-4">
        {state.status === "loading" && <Skeleton rows={6} height="h-24" />}
        {state.status === "error" && <LoadError error={state.error} httpStatus={state.httpStatus} onRetry={() => void reload()} />}
        {data && <Body s={data} tab={tab} history={history} />}
      </div>
    </SettingsPage>
  );
}

function Body({ s, tab, history }: { s: Status; tab: Tab; history: Sample[] }) {
  return (
    <>
      {!s.configured && <p className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">{t("server.notConfigured")}</p>}
      {s.configured && !s.sources.glances && (
        <p role="alert" className="rounded-md border border-border bg-warn-soft p-3 text-sm text-warn">
          {t("server.glancesDown")}
        </p>
      )}
      {tab === "overview" && <Overview s={s} history={history} />}
      {tab === "cpu" && <CpuTab s={s} history={history} />}
      {tab === "memory" && <MemoryTab s={s} history={history} />}
      {tab === "disk" && <DiskTab s={s} history={history} />}
      {tab === "network" && <NetworkTab s={s} history={history} />}
      {tab === "gpu" && <GpuTab s={s} history={history} />}
      {tab === "cooling" && <CoolingTab s={s} history={history} />}
      {tab === "power" && <PowerTab s={s} history={history} />}
      {tab === "info" && <InfoTab s={s} />}
    </>
  );
}

function maxTempOf(s: Status) {
  const maxTemp = Math.max(...s.temperatures.map((x) => x.celsius), s.gpu?.tempC ?? -Infinity);
  const hot = s.temperatures.find((x) => x.celsius === maxTemp);
  return { value: Number.isFinite(maxTemp) ? maxTemp : null, hot };
}

function Overview({ s, history }: { s: Status; history: Sample[] }) {
  const { device } = useDevice();
  const temp = maxTempOf(s);
  const anyFlag = s.throttle && Object.values(s.throttle).some(Boolean);
  return (
    <>
      <section className="flex flex-col gap-3 rounded-md border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-medium">{s.system.model ?? s.system.hostname ?? "—"}</h2>
            {s.system.os && <p className="truncate text-xs text-muted-foreground">{s.system.os}</p>}
          </div>
          <StatusDot tone={s.sources.glances ? "ok" : "danger"}>{t("server.updatedAt")}</StatusDot>
        </div>
        <div className={`grid gap-4 ${device === "phone" ? "grid-cols-2" : "grid-cols-2 @2xl:grid-cols-4"}`}>
          <Stat label={t("server.cpu")} value={s.cpu ? `${s.cpu.percent.toFixed(1)}%` : "—"} sub={s.cpu ? t("server.cores", { count: s.cpu.cores }) : undefined} />
          <Stat label={t("server.memory")} value={s.memory ? `${s.memory.percent.toFixed(1)}%` : "—"} sub={s.memory ? `${bytes(s.memory.used)} / ${bytes(s.memory.total)}` : undefined} />
          <Stat
            label={t("server.temps")}
            value={temp.value === null ? "—" : <span className={tempTone(temp.value, temp.hot?.warning ?? null, temp.hot?.critical ?? null)}>{temp.value.toFixed(1)}°C</span>}
            sub={s.fanRpm !== null ? `${t("server.fan")} ${s.fanRpm} RPM` : undefined}
          />
          <Stat label={t("server.uptime")} value={s.system.uptimeSeconds === null ? "—" : duration(s.system.uptimeSeconds)} />
        </div>
      </section>

      <div className="grid items-start gap-4 grid-cols-1 @2xl:grid-cols-2">
        <SectionCard title={t("server.cpu")}>
          <Chart history={history} label={t("server.cpu")} max={100} format={pct} series={[{ label: t("server.usage"), pick: (x) => x.cpu, color: "var(--primary)", area: true }]} />
        </SectionCard>
        <SectionCard title={t("server.memory")}>
          <Chart history={history} label={t("server.memory")} max={100} format={pct} series={[{ label: t("server.ram"), pick: (x) => x.mem, color: "var(--primary)", area: true }]} />
        </SectionCard>
        <SectionCard title={t("server.tab.network")}>
          <Chart history={history} label={t("server.tab.network")} format={rate} series={[{ label: t("server.net.rx"), pick: (x) => x.rx, color: "var(--ok)", area: true }, { label: t("server.net.tx"), pick: (x) => x.tx, color: "var(--warn)" }]} />
        </SectionCard>
        <SectionCard title={t("server.temps")}>
          <Chart history={history} label={t("server.temps")} format={(v) => `${Math.round(v)}°C`} max={100} series={[{ label: t("server.cooling.temp"), pick: (x) => x.temp, color: "var(--danger)", area: true }]} />
        </SectionCard>
      </div>

      {s.throttle && <PowerCard s={s} anyFlag={Boolean(anyFlag)} />}
    </>
  );
}

function PowerCard({ s, anyFlag }: { s: Status; anyFlag: boolean }) {
  if (!s.throttle) return null;
  const th = s.throttle;
  return (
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
            const now = th[key];
            const past = th[`${key}SinceBoot`];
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
      {anyFlag && th.underVoltageSinceBoot && <p className="text-xs text-muted-foreground">{t("server.powerHint")}</p>}
    </SectionCard>
  );
}

function CpuTab({ s, history }: { s: Status; history: Sample[] }) {
  if (!s.cpu) return <Empty />;
  const cores = s.cpu.perCore;
  const palette = ["var(--primary)", "var(--ok)", "var(--warn)", "var(--danger)"];
  return (
    <>
      <SectionCard title={t("server.cpu")}>
        <UsageRow label={t("server.usage")} value={s.cpu.percent} detail={t("server.cores", { count: s.cpu.cores })} />
        <Chart history={history} label={t("server.cpu")} max={100} format={pct} series={[{ label: t("server.usage"), pick: (x) => x.cpu, color: "var(--primary)", area: true }]} />
        <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
          {s.cpu.load && <Stat label={t("server.load")} value={s.cpu.load.map((l) => l.toFixed(2)).join(" / ")} />}
          {s.cpu.freqMHz !== null && <Stat label={t("server.freq")} value={`${s.cpu.freqMHz} MHz`} />}
        </div>
      </SectionCard>
      {cores.length > 1 && (
        <SectionCard title={t("server.perCore")}>
          <Chart
            history={history}
            label={t("server.perCore")}
            max={100}
            format={pct}
            series={cores.slice(0, 8).map((_, i) => ({ label: `CPU ${i}`, pick: (x: Sample) => x.perCore[i] ?? null, color: palette[i % palette.length]! }))}
          />
          <div className="grid grid-cols-1 gap-x-4 gap-y-2 @lg:grid-cols-2">
            {cores.map((p, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-9 shrink-0 text-xs text-muted-foreground tabular-nums">CPU {i}</span>
                <Meter value={p} label={`CPU ${i}`} />
                <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{Math.round(p)}%</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </>
  );
}

function MemoryTab({ s, history }: { s: Status; history: Sample[] }) {
  if (!s.memory) return <Empty />;
  return (
    <SectionCard title={t("server.memory")}>
      <UsageRow label={t("server.ram")} value={s.memory.percent} detail={`${bytes(s.memory.used)} / ${bytes(s.memory.total)}`} />
      <Chart
        history={history}
        label={t("server.memory")}
        max={100}
        format={pct}
        series={[
          { label: t("server.ram"), pick: (x) => x.mem, color: "var(--primary)", area: true },
          ...(s.swap ? [{ label: t("server.swap"), pick: (x: Sample) => x.swap, color: "var(--warn)" }] : []),
        ]}
      />
      {s.swap && <UsageRow label={t("server.swap")} value={s.swap.percent} detail={`${bytes(s.swap.used)} / ${bytes(s.swap.total)}`} />}
      <Stat label={t("server.free")} value={bytes(s.memory.available)} />
    </SectionCard>
  );
}

function DiskTab({ s, history }: { s: Status; history: Sample[] }) {
  return (
    <>
      <SectionCard title={t("server.diskCapacity")}>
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
                <Meter value={f.percent} label={f.mount} />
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
      <SectionCard title={t("server.diskIo")}>
        {s.diskIo ? (
          <>
            <Chart history={history} label={t("server.diskIo")} format={rate} series={[{ label: t("server.read"), pick: (x) => x.read, color: "var(--ok)", area: true }, { label: t("server.write"), pick: (x) => x.write, color: "var(--warn)" }]} />
            <ul className="flex flex-col gap-1.5">
              {s.diskIo.disks.map((d) => (
                <li key={d.name} className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="text-muted-foreground">{d.name}</span>
                  <span className="tabular-nums">
                    {t("server.read")} {rate(d.readBps)}　{t("server.write")} {rate(d.writeBps)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Empty text={t("server.noDiskIo")} />
        )}
      </SectionCard>
    </>
  );
}

function NetworkTab({ s, history }: { s: Status; history: Sample[] }) {
  if (!s.network) return <Empty text={t("server.noNet")} />;
  return (
    <SectionCard title={t("server.tab.network")}>
      <Chart history={history} label={t("server.tab.network")} format={rate} series={[{ label: t("server.net.rx"), pick: (x) => x.rx, color: "var(--ok)", area: true }, { label: t("server.net.tx"), pick: (x) => x.tx, color: "var(--warn)" }]} />
      <ul className="flex flex-col">
        {s.network.interfaces.map((i) => (
          <li key={i.name} className="flex flex-col gap-1 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{i.name}</span>
              <StatusDot tone={i.isUp ? "ok" : "idle"}>{i.isUp ? (i.speedMbps ? t("server.net.speed", { speed: `${i.speedMbps} Mbps` }) : t("server.updatedAt")) : t("server.net.down")}</StatusDot>
            </div>
            <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground tabular-nums">
              <span>
                {t("server.net.rx")} {rate(i.rxBps)}（{bytes(i.rxTotal)}）
              </span>
              <span>
                {t("server.net.tx")} {rate(i.txBps)}（{bytes(i.txTotal)}）
              </span>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function GpuTab({ s, history }: { s: Status; history: Sample[] }) {
  return (
    <SectionCard title={t("server.gpu")}>
      {s.gpu ? (
        <>
          <Chart history={history} label={t("server.gpuTemp")} format={(v) => `${Math.round(v)}°C`} max={100} series={[{ label: t("server.gpuTemp"), pick: (x) => x.gpuTemp, color: "var(--danger)", area: true }]} />
          <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
            <Stat label={t("server.gpuTemp")} value={s.gpu.tempC === null ? "—" : `${s.gpu.tempC.toFixed(1)}°C`} />
            <Stat label={t("server.gpuClock")} value={s.gpu.clockMHz === null ? "—" : `${s.gpu.clockMHz} MHz`} />
            <Stat label={t("server.gpuMem")} value={s.gpu.memoryMB === null ? "—" : `${s.gpu.memoryMB} MB`} />
            <Stat label={t("server.coreVolts")} value={s.gpu.coreVolts === null ? "—" : `${s.gpu.coreVolts.toFixed(3)} V`} />
          </div>
          <p className="text-xs text-muted-foreground">{t("server.gpuNote")}</p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("server.piMissing")}</p>
      )}
    </SectionCard>
  );
}

function CoolingTab({ s, history }: { s: Status; history: Sample[] }) {
  return (
    <>
      <SectionCard title={t("server.temps")}>
        <Chart history={history} label={t("server.temps")} format={(v) => `${Math.round(v)}°C`} max={100} series={[{ label: t("server.cooling.temp"), pick: (x) => x.temp, color: "var(--danger)", area: true }]} />
        {s.temperatures.length === 0 ? (
          <Empty text={t("server.noTemps")} />
        ) : (
          <ul className="flex flex-col gap-2">
            {s.temperatures.map((x) => (
              <li key={x.label} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-muted-foreground">{x.label}</span>
                <span className={`font-medium tabular-nums ${tempTone(x.celsius, x.warning, x.critical)}`}>{x.celsius.toFixed(1)}°C</span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      <SectionCard title={t("server.fan")}>
        <FanControl />
      </SectionCard>
    </>
  );
}

/** 5V 輸入：低於約 4.63V 會觸發欠壓旗標，4.75V 以下先警示。 */
const voltTone = (v: number) => (v < 4.63 ? "text-danger" : v < 4.75 ? "text-warn" : "text-foreground");

function PowerTab({ s, history }: { s: Status; history: Sample[] }) {
  const p = s.power;
  const anyFlag = Boolean(s.throttle && Object.values(s.throttle).some(Boolean));
  const fmt = (n: number | null, digits: number, unit: string) => (n === null ? "—" : `${n.toFixed(digits)} ${unit}`);
  return (
    <>
      {s.throttle && <PowerCard s={s} anyFlag={anyFlag} />}
      {!p ? (
        <SectionCard title={t("server.tab.power")}>
          <Empty text={t(s.sources.pi ? "server.power.noPmic" : "server.piMissing")} />
        </SectionCard>
      ) : (
        <>
          <SectionCard title={t("server.power.input")}>
            <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4">
              <Stat label={t("server.power.ext5v")} value={p.ext5vV === null ? "—" : <span className={voltTone(p.ext5vV)}>{p.ext5vV.toFixed(2)} V</span>} />
              <Stat label={t("server.power.total")} value={fmt(p.totalWatts, 2, "W")} />
              <Stat label={t("server.power.psuMax")} value={p.psuMaxCurrentMa === null ? "—" : `${(p.psuMaxCurrentMa / 1000).toFixed(1)} A`} />
              <Stat label={t("server.power.usbLimit")} value={p.usbCurrentLimitMa === null ? "—" : `${(p.usbCurrentLimitMa / 1000).toFixed(1)} A`} />
              <Stat label={t("server.power.pmicTemp")} value={p.pmicTempC === null ? "—" : <span className={tempTone(p.pmicTempC, null, null)}>{p.pmicTempC.toFixed(1)}°C</span>} />
            </div>
            <p className="text-xs text-muted-foreground">{t("server.power.totalNote")}</p>
            {p.psuMaxCurrentMa !== null && p.psuMaxCurrentMa < 5000 && <p className="text-xs text-warn">{t("server.power.psuLow", { amps: (p.psuMaxCurrentMa / 1000).toFixed(1) })}</p>}
          </SectionCard>
          <div className="grid items-start gap-4 grid-cols-1 @2xl:grid-cols-2">
            <SectionCard title={t("server.power.ext5v")}>
              <Chart history={history} label={t("server.power.ext5v")} min={4} max={5.5} format={(v) => `${v.toFixed(2)} V`} series={[{ label: t("server.power.ext5v"), pick: (x) => x.ext5v, color: "var(--primary)", area: true }]} />
            </SectionCard>
            <SectionCard title={t("server.power.total")}>
              <Chart history={history} label={t("server.power.total")} format={(v) => `${v.toFixed(2)} W`} series={[{ label: t("server.power.total"), pick: (x) => x.watts, color: "var(--warn)", area: true }]} />
            </SectionCard>
          </div>
          <SectionCard title={t("server.power.rails")}>
            {p.rails.length === 0 ? (
              <Empty />
            ) : (
              <ul className="flex flex-col">
                <li aria-hidden className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_4.5rem] gap-2 border-b border-border pb-2 text-xs text-muted-foreground">
                  <span>{t("server.power.rail")}</span>
                  <span className="text-right">{t("server.power.volts")}</span>
                  <span className="text-right">{t("server.power.amps")}</span>
                  <span className="text-right">{t("server.power.watts")}</span>
                </li>
                {p.rails.map((r) => (
                  <li key={r.name} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_4.5rem] gap-2 border-b border-border py-2 text-sm tabular-nums last:border-b-0 last:pb-0">
                    <span className="min-w-0 truncate font-mono text-xs leading-5">{r.name}</span>
                    <span className="text-right">{r.volts === null ? "—" : r.volts.toFixed(3)}</span>
                    <span className="text-right">{r.amps === null ? "—" : r.amps.toFixed(3)}</span>
                    <span className="text-right">{r.watts === null ? "—" : r.watts.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">{t("server.power.railsNote")}</p>
          </SectionCard>
        </>
      )}
    </>
  );
}

function InfoTab({ s }: { s: Status }) {
  return (
    <>
      <SectionCard title={t("server.tab.info")}>
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
          <Stat label={t("server.hostname")} value={s.system.hostname ?? "—"} />
          <Stat label={t("server.model")} value={s.system.model ?? "—"} />
          <Stat label={t("server.os")} value={s.system.os ?? "—"} />
          <Stat label={t("server.uptime")} value={s.system.uptimeSeconds === null ? "—" : duration(s.system.uptimeSeconds)} />
          <Stat label={t("server.cores", { count: s.cpu?.cores ?? 0 })} value={s.cpu ? t("server.cpu") : "—"} />
        </div>
      </SectionCard>
      <BuildCard build={s.build} />
    </>
  );
}

function BuildCard({ build }: { build: Build | null }) {
  const r = build?.running;
  const commit = r?.commit ? r.commit.slice(0, 7) : null;
  const latest = build?.latest;
  const runState = !latest ? "unknown" : latest.status !== "completed" ? "running" : (latest.conclusion ?? "unknown");
  const runTone = runState === "success" ? "ok" : runState === "running" ? "progress" : runState === "failure" ? "danger" : "idle";
  const up = build?.update;
  const upTone = up?.state === "current" || up?.state === "updated" ? "ok" : up?.state === "updating" ? "progress" : up ? "danger" : "idle";
  return (
    <SectionCard title={t("server.version")}>
      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
        <Stat label={t("server.version.running")} value={r?.version ?? t("server.version.dev")} />
        <Stat label={t("server.version.commit")} value={commit ? <span className="font-mono">{commit}</span> : "—"} />
        <Stat label={t("server.version.builtAt")} value={r?.builtAt ? formatRelative(r.builtAt) : "—"} />
      </div>
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <h3 className="text-sm font-medium">{t("server.build")}</h3>
        {latest ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusDot tone={runTone}>{tx(`server.build.state.${runState}`, runState)}</StatusDot>
            <span className="text-xs text-muted-foreground">
              {t("server.build.latest")} <span className="font-mono">{latest.commit.slice(0, 7)}</span>
              {latest.createdAt && `　${formatRelative(latest.createdAt)}`}
            </span>
            {build?.isLatest === true && <StatusDot tone="ok">{t("server.build.isLatest")}</StatusDot>}
            {build?.isLatest === false && <StatusDot tone="warn">{t("server.build.behind")}</StatusDot>}
            {build?.isLatest === null && <StatusDot tone="idle">{t("server.build.compare")}</StatusDot>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t("server.build.unavailable")}</p>
        )}
      </div>
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <h3 className="text-sm font-medium">{t("server.update")}</h3>
        {up ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusDot tone={upTone}>{tx(`server.update.${up.state}`, up.state)}</StatusDot>
            {up.message && <span className="text-xs text-muted-foreground">{up.message}</span>}
            {up.checkedAt && <span className="text-xs text-muted-foreground">{t("server.update.checkedAt", { time: formatRelative(up.checkedAt) })}</span>}
            {up.updatedAt && <span className="text-xs text-muted-foreground">{t("server.update.updatedAt", { time: formatRelative(up.updatedAt) })}</span>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t("server.update.unknown")}</p>
        )}
      </div>
    </SectionCard>
  );
}
