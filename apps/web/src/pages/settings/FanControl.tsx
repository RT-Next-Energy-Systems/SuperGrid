// 風扇（SYS-5、ADR 0023）：即時轉速，管理員可切換自動／手動並用拉桿調整轉速。
// 轉速每 2 秒更新（api 直接讀主機的 /sys）；拉桿放開約 0.4 秒後才送出，避免拖動時一直寫入。
import { useEffect, useRef, useState } from "react";
import { Segmented } from "../../components/app/Segmented";
import { ErrorText } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useApi, useInterval } from "../../lib/use-api";

interface FanInfo {
  supported: boolean;
  rpm?: number | null;
  percent?: number | null;
  controllable?: boolean;
  canControl?: boolean;
  mode?: "auto" | "manual";
  requested?: { mode: "auto" } | { mode: "manual"; percent: number };
  safety?: boolean;
  safetyCelsius?: number;
}

const REFRESH_MS = 2000;
const SEND_DELAY_MS = 400;

export function FanControl() {
  const { state, reload, setState } = useApi<FanInfo>("/server-status/fan");
  const [draft, setDraft] = useState<number | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useInterval(() => {
    if (!document.hidden) void reload();
  }, REFRESH_MS);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  if (state.status !== "ready" || !state.data.supported) return null;
  const f = state.data;
  const manual = f.requested?.mode === "manual" && !f.safety;
  const applied = f.mode === "manual";
  const shown = draft ?? (f.requested?.mode === "manual" ? f.requested.percent : (f.percent ?? 0));
  const enabled = Boolean(f.canControl && f.controllable);

  async function send(body: { mode: "auto" } | { mode: "manual"; percent: number }) {
    setError(null);
    const res = await api<FanInfo>("PUT", "/server-status/fan", body);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setState({ status: "ready", data: res.data });
  }

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-muted-foreground">{t("server.fan")}</span>
        <span className="text-sm font-medium tabular-nums" data-testid="fan-rpm" aria-live="off">
          {f.rpm === null || f.rpm === undefined ? "—" : `${f.rpm} RPM`}
          {f.percent !== null && f.percent !== undefined && <span className="ml-2 text-xs font-normal text-muted-foreground">{t("server.fan.pwm", { percent: f.percent })}</span>}
        </span>
      </div>

      {f.canControl && (
        <>
          <div className="self-start">
            <Segmented
              label={t("server.fan.mode")}
              value={manual ? "manual" : "auto"}
              onChange={(v) => {
                if (!enabled) return;
                if (timer.current) clearTimeout(timer.current);
                setDraft(null);
                void send(v === "auto" ? { mode: "auto" } : { mode: "manual", percent: f.percent ?? 50 });
              }}
              options={[
                { value: "auto", label: t("server.fan.auto") },
                { value: "manual", label: t("server.fan.manual") },
              ]}
            />
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={shown}
              disabled={!enabled || !manual}
              aria-label={t("server.fan.speed")}
              aria-valuetext={`${shown}%`}
              data-testid="fan-slider"
              className="h-6 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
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
          {!f.controllable && <p className="text-xs text-muted-foreground">{t("server.fan.serviceDown")}</p>}
          {f.safety && (
            <p role="alert" className="text-xs text-warn">
              {t("server.fan.safety", { celsius: f.safetyCelsius ?? 70 })}
            </p>
          )}
          {manual && applied && <p className="text-xs text-muted-foreground">{t("server.fan.manualNote", { celsius: f.safetyCelsius ?? 70 })}</p>}
          <ErrorText error={error} />
        </>
      )}
    </div>
  );
}
