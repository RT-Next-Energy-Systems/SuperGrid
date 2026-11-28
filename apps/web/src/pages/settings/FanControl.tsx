// 風扇（SYS-5、ADR 0023）：「散熱」分頁的內容。即時轉速與 PWM、轉速歷程圖，管理員可選
// 自動／省電／標準／性能（4 檔位溫控曲線，由主機的 fan-control.sh 執行）或手動（0–100%）。
// 轉速每 2 秒更新（api 直接讀主機的 /sys）；拉桿放開約 0.4 秒後才送出，避免拖動時一直寫入。
import { useEffect, useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { LineChart } from "../../components/app/LineChart";
import { Select } from "../../components/app/Select";
import { button } from "../../components/app/styles";
import { type CurvePoint, CURVE_MAX_C, CURVE_MIN_C, curveProblem, fromPreset, sameCurve } from "../../lib/fanCurve";
import { ErrorText, StatusDot } from "../../components/app/ui";
import { t, tx } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useApi, useInterval } from "../../lib/use-api";

type Curve = { celsius: number; percent: number }[];
type CurveName = "eco" | "standard" | "performance";
type Mode = "manual" | "custom" | CurveName;
type Request = { mode: "manual"; percent: number } | { mode: CurveName } | { mode: "custom"; points: Curve };

interface FanInfo {
  supported: boolean;
  rpm?: number | null;
  percent?: number | null;
  controllable?: boolean;
  canControl?: boolean;
  mode?: Mode;
  tempC?: number | null;
  curves?: Record<CurveName, Curve>;
  customCurve?: Curve | null;
  hysteresisCelsius?: number;
  requested?: Request;
  safety?: boolean;
  safetyCelsius?: number;
  /** 主機上的 fan-control.sh 太舊，不認得曲線與自訂模式。 */
  scriptOutdated?: boolean;
  /** 後端記憶體緩衝的近 60 筆風扇轉速取樣。 */
  history?: (number | null)[];
}

const REFRESH_MS = 2000;
const SEND_DELAY_MS = 400;
const CAPACITY = 60;
const MODES: Mode[] = ["eco", "standard", "performance", "custom", "manual"];

/** 曲線圖：X 為溫度，Y 為 PWM%；階梯線，目前溫度畫一條直線。 */
function CurveGraph({ curve, tempC, safety }: { curve: Curve; tempC: number | null; safety: number }) {
  const lo = 30;
  const hi = safety + 10;
  const x = (c: number) => ((Math.min(Math.max(c, lo), hi) - lo) / (hi - lo)) * 300;
  const y = (p: number) => 80 - (p / 100) * 80;
  let d = `M0,${y(0)}`;
  let prev = 0;
  for (const pt of curve) {
    d += ` L${x(pt.celsius)},${y(prev)} L${x(pt.celsius)},${y(pt.percent)}`;
    prev = pt.percent;
  }
  d += ` L300,${y(prev)}`;
  return (
    <div className="flex min-w-0 gap-2">
      <div aria-hidden className="flex w-12 shrink-0 flex-col justify-between text-right text-2xs leading-none text-muted-foreground tabular-nums">
        <span>100%</span>
        <span>50%</span>
        <span>0%</span>
      </div>
      <div className="min-w-0 flex-1">
        <svg viewBox="0 0 300 80" preserveAspectRatio="none" role="img" aria-label={curve.map((p) => `${p.celsius}°C ${p.percent}%`).join("，")} className="h-24 w-full overflow-visible rounded-sm bg-muted/40">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={0} x2={300} y1={80 * f} y2={80 * f} stroke="var(--border)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <path d={d} fill="none" stroke="var(--primary)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          {tempC !== null && <line x1={x(tempC)} x2={x(tempC)} y1={0} y2={80} stroke="var(--warn)" strokeWidth={1.5} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
        </svg>
        <div aria-hidden className="mt-1 flex justify-between text-2xs leading-none text-muted-foreground tabular-nums">
          <span>{lo}°C</span>
          <span>{hi}°C</span>
        </div>
      </div>
    </div>
  );
}

/** 自訂曲線編輯（SYS-5）：4 檔，每檔「達到幾°C 用幾 % 轉速」；可從三種預設複製當起點。通過檢查才能儲存。 */
function CurveEditor({ saved, presets, tempC, safety, enabled, onSave }: { saved: Curve; presets: Record<CurveName, Curve> | undefined; tempC: number | null; safety: number; enabled: boolean; onSave: (c: Curve) => Promise<void> }) {
  const [draft, setDraft] = useState<Curve>(saved);
  const [saving, setSaving] = useState(false);
  // 伺服器上的曲線變了（別人改、或剛儲存）就跟著更新草稿。
  const savedKey = saved.map((p) => `${p.celsius}:${p.percent}`).join(" ");
  useEffect(() => setDraft(saved), [savedKey]);
  const problem = curveProblem(draft as CurvePoint[]);
  const changed = !sameCurve(draft, saved);
  const set = (row: number, field: "celsius" | "percent", raw: string) => setDraft(draft.map((p, i) => (i === row ? { ...p, [field]: raw === "" ? Number.NaN : Number(raw) } : p)));
  const cell = "h-9 w-20 rounded-md border bg-background px-2 text-right text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:h-11";
  return (
    <div className="flex flex-col gap-3" data-testid="fan-curve-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">{t("server.cooling.curve")}</span>
        {presets && (
          <Select aria-label={t("server.fan.copyFrom")} size="sm" value="" disabled={!enabled} onChange={(e) => e.target.value && setDraft(fromPreset(presets[e.target.value as CurveName]))}>
            <option value="">{t("server.fan.copyFrom")}</option>
            {(["eco", "standard", "performance"] as const).map((n) => (
              <option key={n} value={n}>
                {tx(`server.fan.mode.${n}`)}
              </option>
            ))}
          </Select>
        )}
      </div>
      <CurveGraph curve={Number.isNaN(draft.reduce((a, p) => a + p.celsius + p.percent, 0)) ? saved : draft} tempC={tempC} safety={safety} />
      <ol className="flex flex-col gap-2" aria-label={t("server.cooling.curve")}>
        {draft.map((p, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="w-14 shrink-0 text-muted-foreground">{t("server.fan.step", { n: i + 1 })}</span>
            <label className="flex items-center gap-1">
              <span className="sr-only">{t("server.fan.stepTemp", { n: i + 1 })}</span>
              <input type="number" inputMode="numeric" min={CURVE_MIN_C} max={CURVE_MAX_C} step={1} value={Number.isNaN(p.celsius) ? "" : p.celsius} disabled={!enabled} aria-invalid={problem?.row === i && problem.field === "celsius"} data-testid={`fan-point-temp-${i}`} onChange={(e) => set(i, "celsius", e.target.value)} className={`${cell} ${problem?.row === i && problem.field === "celsius" ? "border-danger" : "border-input"}`} />
              <span aria-hidden>°C</span>
            </label>
            <G.chevronRight size={14} aria-hidden className="text-muted-foreground" />
            <label className="flex items-center gap-1">
              <span className="sr-only">{t("server.fan.stepSpeed", { n: i + 1 })}</span>
              <input type="number" inputMode="numeric" min={0} max={100} step={5} value={Number.isNaN(p.percent) ? "" : p.percent} disabled={!enabled} aria-invalid={problem?.row === i && problem.field === "percent"} data-testid={`fan-point-percent-${i}`} onChange={(e) => set(i, "percent", e.target.value)} className={`${cell} ${problem?.row === i && problem.field === "percent" ? "border-danger" : "border-input"}`} />
              <span aria-hidden>%</span>
            </label>
          </li>
        ))}
      </ol>
      {problem && (
        <p role="alert" className="text-xs text-danger" data-testid="fan-curve-problem">
          {t(`server.fan.problem.${problem.reason}`, { n: problem.row + 1, min: CURVE_MIN_C, max: CURVE_MAX_C })}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{t("server.fan.customNote", { min: CURVE_MIN_C, max: CURVE_MAX_C, celsius: safety })}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className={button.sm.primary}
          disabled={!enabled || Boolean(problem) || !changed || saving}
          data-testid="fan-curve-save"
          onClick={async () => {
            setSaving(true);
            await onSave(draft);
            setSaving(false);
          }}
        >
          {t("task.save")}
        </button>
        <button type="button" className={button.sm.ghost} disabled={!changed || saving} onClick={() => setDraft(saved)}>
          {t("role.cancel")}
        </button>
      </div>
    </div>
  );
}

export function FanControl() {
  const { state, reload, setState } = useApi<FanInfo>("/server-status/fan");
  const [draft, setDraft] = useState<number | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [rpmHistory, setRpmHistory] = useState<(number | null)[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useInterval(() => {
    if (!document.hidden) void reload();
  }, REFRESH_MS);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const data = state.status === "ready" ? state.data : null;
  useEffect(() => {
    if (!data?.supported) return;
    setRpmHistory((h) => {
      if (h.length === 0 && data.history && data.history.length > 0) {
        return data.history.slice(-CAPACITY);
      }
      return [...h, data.rpm ?? null].slice(-CAPACITY);
    });
  }, [data]);

  if (state.status !== "ready") return null;
  const f = state.data;
  if (!f.supported) return <p className="text-sm text-muted-foreground">{t("server.fan.unsupported")}</p>;
  const requested: Mode = f.requested?.mode && MODES.includes(f.requested.mode) ? f.requested.mode : "standard";
  const shown = draft ?? (f.requested?.mode === "manual" ? f.requested.percent : (f.percent ?? 0));
  const enabled = Boolean(f.canControl && f.controllable);
  // 舊腳本只認得手動；其他模式停用並說明怎麼更新，不要讓人按了沒反應。
  const modeEnabled = (m: Mode) => enabled && (!f.scriptOutdated || m === "manual");
  const safetyC = f.safetyCelsius ?? 70;
  const curve = requested === "eco" || requested === "standard" || requested === "performance" ? f.curves?.[requested] : undefined;

  async function send(body: Request) {
    setError(null);
    const res = await api<FanInfo>("PUT", "/server-status/fan", body);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setState({ status: "ready", data: res.data });
  }

  return (
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-sm text-muted-foreground">{t("server.fan")}</span>
        <span className="text-sm font-medium tabular-nums" data-testid="fan-rpm" aria-live="off">
          {f.rpm === null || f.rpm === undefined ? "—" : `${f.rpm} RPM`}
          {f.percent !== null && f.percent !== undefined && <span className="ml-2 text-xs font-normal text-muted-foreground">{t("server.fan.pwm", { percent: f.percent })}</span>}
        </span>
      </div>

      <LineChart label={t("server.cooling.fanHistory")} capacity={CAPACITY} format={(v) => `${Math.round(v)}`} series={[{ label: "RPM", values: rpmHistory, color: "var(--primary)", area: true }]} />

      {f.safety && (
        <p role="alert" className="text-xs text-warn">
          {t("server.fan.safetyFull", { celsius: safetyC })}
        </p>
      )}

      {f.canControl && (
        <>
          <div role="radiogroup" aria-label={t("server.fan.mode")} className="grid grid-cols-2 gap-2 @md:grid-cols-5">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={requested === m}
                disabled={!modeEnabled(m)}
                data-testid={`fan-mode-${m}`}
                onClick={() => {
                  if (timer.current) clearTimeout(timer.current);
                  setDraft(null);
                  void send(m === "manual" ? { mode: "manual", percent: f.percent ?? 50 } : m === "custom" ? { mode: "custom", points: f.customCurve ?? fromPreset(f.curves?.standard ?? []) } : { mode: m });
                }}
                className={`flex min-h-11 cursor-pointer items-center rounded-md border px-3 py-2 text-left text-sm transition-colors duration-120 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
                  requested === m ? "border-primary bg-accent font-medium" : "border-border hover:bg-accent/50"
                }`}
              >
                {tx(`server.fan.mode.${m}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{tx(`server.fan.mode.${requested}Hint`)}</p>

          {requested === "manual" && (
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={shown}
                disabled={!enabled}
                aria-label={t("server.fan.speed")}
                aria-valuetext={`${shown}%`}
                data-testid="fan-slider"
                className="h-8 min-w-0 flex-1 cursor-pointer accent-primary pointer-coarse:h-11 pointer-coarse:touch-pan-y disabled:cursor-not-allowed disabled:opacity-50"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDraft(v);
                  if (timer.current) clearTimeout(timer.current);
                  timer.current = setTimeout(() => {
                    void send({ mode: "manual", percent: v }).then(() => setDraft(null));
                  }, SEND_DELAY_MS);
                }}
              />
              <span className="w-10 text-right text-sm tabular-nums">{shown}%</span>
            </div>
          )}
          {requested === "custom" && f.requested?.mode === "custom" && (
            <CurveEditor saved={f.requested.points} presets={f.curves} tempC={f.tempC ?? null} safety={safetyC} enabled={enabled} onSave={(points) => send({ mode: "custom", points })} />
          )}
          {curve && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{t("server.cooling.curve")}</span>
                <StatusDot tone="idle">{t("server.fan.applied", { mode: tx(`server.fan.mode.${f.mode ?? "auto"}`) })}</StatusDot>
              </div>
              <CurveGraph curve={curve} tempC={f.tempC ?? null} safety={safetyC} />
              <p className="text-xs text-muted-foreground">{t("server.fan.curveNote", { celsius: safetyC, hyst: f.hysteresisCelsius ?? 3 })}</p>
            </div>
          )}
          {!f.controllable && <p className="text-xs text-muted-foreground">{t("server.fan.serviceDown")}</p>}
          {f.scriptOutdated && (
            <p role="alert" className="rounded-md border border-border bg-accent/50 p-3 text-xs" data-testid="fan-script-outdated">
              {t("server.fan.scriptOutdated")}
            </p>
          )}
          <ErrorText error={error} />
        </>
      )}
    </div>
  );
}
