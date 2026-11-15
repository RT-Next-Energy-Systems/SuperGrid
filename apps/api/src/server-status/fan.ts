// 風扇（SYS-5、ADR 0023）：api 容器沒有寫 /sys 的權限，所以
// - 讀：直接讀主機的 /sys（容器看得到 hwmon），轉速是即時的；
// - 寫：把想要的狀態寫進控制檔，由主機上以 root 執行的 scripts/pi/fan-control.sh 套用，並回報套用結果。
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

export type FanRequest = { mode: "auto" } | { mode: "manual"; percent: number } | { mode: FanCurveName };
export type FanMode = "auto" | "manual" | FanCurveName;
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
  hysteresisCelsius: number;
  /** 使用者最後一次要求的狀態。 */
  requested: FanRequest;
  /** 溫度過高，腳本已強制切回自動。 */
  safety: boolean;
  safetyCelsius: number;
}

/** 腳本每 2 秒寫一次狀態；超過這個時間沒更新就當作服務沒在跑。 */
const STATUS_STALE_S = 15;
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

export function createFanService(opts: FanOptions) {
  const sysRoot = opts.sysRoot ?? "/sys";
  const now = opts.now ?? (() => new Date());

  async function state(): Promise<FanState> {
    const fan = await findFan(sysRoot);
    const rpm = fan ? num(await readText(join(fan, "fan1_input"))) : null;
    const pwm = fan ? num(await readText(join(fan, "pwm1"))) : null;

    let requested: FanRequest = { mode: "auto" };
    if (opts.controlFile) {
      try {
        const c = JSON.parse((await readText(opts.controlFile)) ?? "null") as { mode?: string; percent?: number } | null;
        if (isCurve(c?.mode)) requested = { mode: c.mode };
        else if (c?.mode === "manual" && typeof c.percent === "number") requested = { mode: "manual", percent: Math.min(100, Math.max(0, Math.round(c.percent))) };
      } catch {
        // 控制檔壞掉就當作自動。
      }
    }

    let running = false;
    let mode: FanMode = "auto";
    let safety = false;
    let tempC: number | null = null;
    if (opts.statusFile) {
      try {
        const s = JSON.parse((await readText(opts.statusFile)) ?? "null") as { updatedAt?: number; mode?: string; safety?: boolean; tempC?: number | null } | null;
        if (s && typeof s.updatedAt === "number" && now().getTime() / 1000 - s.updatedAt <= STATUS_STALE_S) {
          running = true;
          mode = s.mode === "manual" ? "manual" : isCurve(s.mode) ? s.mode : "auto";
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
      hysteresisCelsius: FAN_HYSTERESIS_CELSIUS,
      requested,
      safety,
      safetyCelsius: FAN_SAFETY_CELSIUS,
    };
  }

  /** 寫入控制檔（先寫暫存檔再改名，腳本不會讀到一半的內容）。 */
  async function request(req: FanRequest) {
    if (!opts.controlFile) throw new FanUnavailableError();
    const body = JSON.stringify({ ...req, updatedAt: Math.floor(now().getTime() / 1000) });
    const tmp = `${opts.controlFile}.tmp`;
    await writeFile(tmp, body, { mode: 0o644 });
    await rename(tmp, opts.controlFile);
  }

  return { state, request };
}

export type FanService = ReturnType<typeof createFanService>;
