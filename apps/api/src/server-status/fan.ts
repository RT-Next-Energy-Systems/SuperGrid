// 風扇（SYS-5、ADR 0023）：api 容器沒有寫 /sys 的權限，所以
// - 讀：直接讀主機的 /sys（容器看得到 hwmon），轉速是即時的；
// - 寫：把想要的狀態寫進控制檔，由主機上以 root 執行的 scripts/pi/fan-control.sh 套用，並回報套用結果。
import { randomUUID } from "node:crypto";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface FanOptions {
  /** 預設 /sys；測試時指向假的目錄。 */
  sysRoot?: string;
  /** api 寫、主機腳本讀。沒設定表示不支援控制。 */
  controlFile?: string;
  /** 主機腳本寫、api 讀：套用的結果與是否被安全機制切回自動。 */
  statusFile?: string;
  now?: () => Date;
}

/** 風扇曲線（SYS-5）：4 檔位，達到該溫度（°C）就用該檔的 PWM%；低於第 1 檔為 0%（停轉）。降檔有 3°C 遲滯。與 scripts/pi/fan-control.sh 一致（fan.test.ts 會比對）。 */
export const FAN_CURVE_NAMES = ["eco", "standard", "performance"] as const;
export type FanCurveName = (typeof FAN_CURVE_NAMES)[number];
export type FanCurve = ReadonlyArray<{ celsius: number; percent: number }>;
export const FAN_CURVES: Record<FanCurveName, FanCurve> = {
  eco: [
    { celsius: 55, percent: 25 },
    { celsius: 60, percent: 45 },
    { celsius: 65, percent: 70 },
    { celsius: 70, percent: 100 },
  ],
  standard: [
    { celsius: 50, percent: 30 },
    { celsius: 58, percent: 50 },
    { celsius: 65, percent: 75 },
    { celsius: 70, percent: 100 },
  ],
  performance: [
    { celsius: 40, percent: 35 },
    { celsius: 50, percent: 55 },
    { celsius: 60, percent: 80 },
    { celsius: 70, percent: 100 },
  ],
};
export const FAN_HYSTERESIS_CELSIUS = 3;

/** 自訂曲線（SYS-5）：固定 4 檔；溫度須嚴格遞增、在 30 到 69°C（70°C 起一律全速）；PWM% 須單調不減。 */
export const CUSTOM_CURVE_POINTS = 4;
export const CUSTOM_MIN_CELSIUS = 30;
export const CUSTOM_MAX_CELSIUS = 69;

export function validCustomCurve(points: unknown): points is { celsius: number; percent: number }[] {
  if (!Array.isArray(points) || points.length !== CUSTOM_CURVE_POINTS) return false;
  let prevC = CUSTOM_MIN_CELSIUS - 1;
  let prevP = 0;
  for (const p of points) {
    const c = (p as { celsius?: unknown })?.celsius;
    const pct = (p as { percent?: unknown })?.percent;
    if (!Number.isInteger(c) || !Number.isInteger(pct)) return false;
    if ((c as number) <= prevC || (c as number) > CUSTOM_MAX_CELSIUS) return false;
    if ((pct as number) < prevP || (pct as number) > 100) return false;
    prevC = c as number;
    prevP = pct as number;
  }
  return true;
}

export type FanRequest = { mode: "auto" } | { mode: "manual"; percent: number } | { mode: FanCurveName } | { mode: "custom"; points: { celsius: number; percent: number }[] };
export type FanMode = "auto" | "manual" | "custom" | FanCurveName;
const isCurve = (m: unknown): m is FanCurveName => FAN_CURVE_NAMES.includes(m as FanCurveName);

export interface FanState {
  /** 這台機器有可讀的風扇（Pi 5 的 pwmfan）。 */
  supported: boolean;
  rpm: number | null;
  /** 目前的 PWM，0 到 100。 */
  percent: number | null;
  /** 控制服務（fan-control.sh）有在執行，才能改。 */
  controllable: boolean;
  /** 已套用的模式；安全機制觸發時是 auto，即使要求的是 manual。 */
  mode: FanMode;
  /** 腳本最後一次讀到的 SoC 溫度（°C）。 */
  tempC: number | null;
  /** 可選的曲線，介面畫圖用。 */
  curves: typeof FAN_CURVES;
  /** 最後一次儲存的自訂曲線（沒存過為 null）；介面用它當自訂模式的起點。 */
  customCurve: { celsius: number; percent: number }[] | null;
  hysteresisCelsius: number;
  /** 使用者最後一次要求的狀態。 */
  requested: FanRequest;
  /** 溫度過高，腳本已強制切回自動。 */
  safety: boolean;
  safetyCelsius: number;
  /** 主機上腳本回報的版本；舊腳本沒有這個欄位（null）。 */
  scriptVersion: number | null;
  /** 控制服務在跑，但腳本比 api 期待的舊：它會把曲線與自訂模式一律當自動。 */
  scriptOutdated: boolean;
}

/** 腳本每 2 秒寫一次狀態；超過這個時間沒更新就當作服務沒在跑。 */
const STATUS_STALE_S = 15;
/** 與 scripts/pi/fan-control.sh 的 SCRIPT_VERSION 一致；主機上的腳本版本低於它（或沒回報）就是舊版，不認得曲線與自訂模式。 */
export const FAN_SCRIPT_VERSION = 3;
/** 與 scripts/pi/fan-control.sh 的 SAFE_C 一致。 */
export const FAN_SAFETY_CELSIUS = 70;

const num = (text: string | null) => {
  const n = Number(text?.trim());
  return text !== null && text.trim() !== "" && Number.isFinite(n) ? n : null;
};

async function readText(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function findFan(sysRoot: string): Promise<string | null> {
  const base = join(sysRoot, "class", "hwmon");
  let dirs: string[] = [];
  try {
    dirs = await readdir(base);
  } catch {
    return null;
  }
  for (const d of dirs) {
    if ((await readText(join(base, d, "name")))?.trim() === "pwmfan") return join(base, d);
  }
  return null;
}

export class FanUnavailableError extends Error {}
export class InvalidCurveError extends Error {}

export function createFanService(opts: FanOptions) {
  const sysRoot = opts.sysRoot ?? "/sys";
  const now = opts.now ?? (() => new Date());

  async function state(): Promise<FanState> {
    const fan = await findFan(sysRoot);
    const rpm = fan ? num(await readText(join(fan, "fan1_input"))) : null;
    const pwm = fan ? num(await readText(join(fan, "pwm1"))) : null;

    let requested: FanRequest = { mode: "auto" };
    let customCurve: { celsius: number; percent: number }[] | null = null;
    if (opts.controlFile) {
      try {
        const c = JSON.parse((await readText(opts.controlFile)) ?? "null") as { mode?: string; percent?: number; custom?: unknown } | null;
        if (validCustomCurve(c?.custom)) customCurve = c.custom;
        if (c?.mode === "custom" && customCurve) requested = { mode: "custom", points: customCurve };
        else if (isCurve(c?.mode)) requested = { mode: c.mode };
        else if (c?.mode === "manual" && typeof c.percent === "number") requested = { mode: "manual", percent: Math.min(100, Math.max(0, Math.round(c.percent))) };
      } catch {
        // 控制檔壞掉就當作自動。
      }
    }

    let running = false;
    let mode: FanMode = "auto";
    let safety = false;
    let tempC: number | null = null;
    let scriptVersion: number | null = null;
    if (opts.statusFile) {
      try {
        const s = JSON.parse((await readText(opts.statusFile)) ?? "null") as { updatedAt?: number; version?: number; mode?: string; safety?: boolean; tempC?: number | null } | null;
        if (s && typeof s.updatedAt === "number" && now().getTime() / 1000 - s.updatedAt <= STATUS_STALE_S) {
          running = true;
          scriptVersion = Number.isInteger(s.version) ? (s.version as number) : null;
          mode = s.mode === "manual" ? "manual" : s.mode === "custom" ? "custom" : isCurve(s.mode) ? s.mode : "auto";
          safety = s.safety === true;
          tempC = typeof s.tempC === "number" ? s.tempC : null;
        }
      } catch {
        // 沒有狀態檔：服務沒在跑。
      }
    }

    return {
      supported: fan !== null,
      rpm,
      percent: pwm === null ? null : Math.round((Math.min(255, Math.max(0, pwm)) / 255) * 100),
      controllable: Boolean(fan && opts.controlFile && running),
      mode,
      tempC,
      curves: FAN_CURVES,
      customCurve,
      hysteresisCelsius: FAN_HYSTERESIS_CELSIUS,
      requested,
      safety,
      safetyCelsius: FAN_SAFETY_CELSIUS,
      scriptVersion,
      scriptOutdated: running && (scriptVersion ?? 0) < FAN_SCRIPT_VERSION,
    };
  }

  /** 寫入控制檔（先寫暫存檔再改名，腳本不會讀到一半的內容）。 */
  async function request(req: FanRequest) {
    if (!opts.controlFile) throw new FanUnavailableError();
    // 自訂曲線永遠留在檔案的 custom 欄位：切到別的模式再切回來，不必重新輸入。
    let custom: unknown = null;
    try {
      const prev = JSON.parse((await readText(opts.controlFile)) ?? "null") as { custom?: unknown } | null;
      if (validCustomCurve(prev?.custom)) custom = prev.custom;
    } catch {
      // 舊檔壞了就當作沒有。
    }
    if (req.mode === "custom") {
      if (!validCustomCurve(req.points)) throw new InvalidCurveError();
      custom = req.points;
    }
    const { points: _points, ...rest } = req as FanRequest & { points?: unknown };
    const body = JSON.stringify({ ...rest, ...(custom ? { custom } : {}), updatedAt: Math.floor(now().getTime() / 1000) });
    const tmp = `${opts.controlFile}.${randomUUID()}.tmp`;
    await writeFile(tmp, body, { mode: 0o644 });
    await rename(tmp, opts.controlFile);
  }

  return { state, request };
}

export type FanService = ReturnType<typeof createFanService>;
