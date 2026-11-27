import { z } from "zod";

const csv = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  // 瀏覽器看到的網址。開發時為 Vite（5173），經 proxy 轉到 API。
  BETTER_AUTH_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  // 允許登入的 Email 網域，以逗號分隔；留空表示不限制。
  AUTH_ALLOWED_EMAIL_DOMAINS: csv,
  // 沒有任何管理員時，這些 Email 的成員自動成為管理員（第一位管理員、復原用）。
  INITIAL_ADMIN_EMAILS: csv,
  // 日期計算（到期提醒、日曆）使用的時區。
  APP_TIMEZONE: z.string().default("Asia/Taipei"),
  // 知識庫「嵌入」區塊允許的網域，以逗號分隔（含子網域）；留空使用內建清單（KB-50）。
  EMBED_ALLOWED_HOSTS: csv,
  // 附件、KiCad 快取等本機資料的根目錄。
  DATA_DIR: z.string().default("./data"),
  // GitHub App（ADR 0002）。未設定時 GitHub 功能停用，其餘功能照常。
  GITHUB_APP_ID: z.string().optional(),
  // PEM；.env 中可用字面的 \n 表示換行。
  GITHUB_APP_PRIVATE_KEY: z
    .string()
    .optional()
    .transform((v) => v?.replace(/\\n/g, "\n")),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  // 成員自行連結 GitHub 帳號（OAuth）用。
  GITHUB_APP_CLIENT_ID: z.string().optional(),
  GITHUB_APP_CLIENT_SECRET: z.string().optional(),
  GITHUB_APP_SLUG: z.string().optional(),
  // GitHub REST API 位址；預設 https://api.github.com。GitHub Enterprise 或以假伺服器端到端測試時才設定。
  GITHUB_API_URL: z.url().optional(),
  // 正式環境：啟動時自動套用資料庫遷移，並由 API 提供前端靜態檔（ADR 0001）。
  MIGRATE_ON_START: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  WEB_DIST: z.string().optional(),
  // 伺服器狀態（SYS-2、ADR 0021）：Glances 的位址，以及 Pi 主機腳本寫的 JSON 路徑。都沒設定時頁面顯示未設定。
  GLANCES_URL: z.url().optional(),
  PI_METRICS_FILE: z.string().optional(),
  // 風扇控制（SYS-5、ADR 0023）：api 寫控制檔、主機腳本寫狀態檔。
  FAN_CONTROL_FILE: z.string().optional(),
  FAN_STATUS_FILE: z.string().optional(),
  // 釋放記憶體（SYS-6）：api 寫請求檔、主機的 memory-release.sh 寫狀態檔。
  MEMORY_CONTROL_FILE: z.string().optional(),
  MEMORY_STATUS_FILE: z.string().optional(),
  // 版本與建置狀態（SYS-2）：映像建置時寫入；BUILD_REPO 供查 GitHub Actions，UPDATE_STATUS_FILE 是 update.sh 寫的狀態。
  SG_VERSION: z.string().optional(),
  SG_COMMIT: z.string().optional(),
  SG_BUILT_AT: z.string().optional(),
  BUILD_REPO: z.string().optional(),
  BUILD_STATUS_TOKEN: z.string().optional(),
  UPDATE_STATUS_FILE: z.string().optional(),
  // KiCad 檔案快取上限（MB）。
  KICAD_CACHE_MAX_MB: z.coerce.number().int().positive().default(500),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  return parsed.data;
}
