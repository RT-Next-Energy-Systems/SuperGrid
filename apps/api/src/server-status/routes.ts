// 設定的「伺服器狀態」（SYS-2、ADR 0021）。
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import { parseBody } from "../http.js";
import { FAN_CURVE_NAMES, type FanService, FanUnavailableError, InvalidCurveError, validCustomCurve } from "./fan.js";
import type { BuildService } from "./build.js";
import { MemoryCooldownError, type MemoryService } from "./memory.js";
import type { ServerStatusService } from "./service.js";

const fanInput = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("auto") }),
  z.object({ mode: z.literal("manual"), percent: z.number().int().min(0).max(100) }),
  z.object({ mode: z.enum(FAN_CURVE_NAMES) }),
  z.object({ mode: z.literal("custom"), points: z.array(z.object({ celsius: z.number().int(), percent: z.number().int() })).refine(validCustomCurve) }),
]);

export function serverStatusRoutes(service: ServerStatusService, fan?: FanService, build?: BuildService, memory?: MemoryService) {
  const app = new Hono<AuthEnv>();
  app.get("/server-status", requirePermission("system.server.view"), async (c) => {
    const status = await service.get();
    return c.json({ configured: service.configured, ...status, history: service.history?.() ?? [], build: build ? await build.get() : null });
  });

  // SYS-5：風扇。即時轉速與狀態有「查看」權限者都看得到；調整需要「控制風扇」。
  app.get("/server-status/fan", requirePermission("system.server.view"), async (c) => {
    if (!fan) return c.json({ supported: false });
    const history = service.history?.().map((h) => h.fanRpm) ?? [];
    return c.json({ ...(await fan.state()), history, canControl: c.get("access").permissions.has("system.server.fan") });
  });

  app.put("/server-status/fan", requirePermission("system.server.fan"), async (c) => {
    const input = await parseBody(c, fanInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (!fan) return c.json({ error: "fan_unavailable" }, 503);
    const before = await fan.state();
    if (!before.supported || !before.controllable) return c.json({ error: "fan_unavailable" }, 503);
    // 舊腳本只認得自動與手動，其他模式會被它當自動：不寫入，免得介面顯示已選擇、風扇卻沒變。
    if (before.scriptOutdated && input.mode !== "auto" && input.mode !== "manual") return c.json({ error: "fan_script_outdated" }, 409);
    try {
      await fan.request(input);
    } catch (err) {
      if (err instanceof FanUnavailableError) return c.json({ error: "fan_unavailable" }, 503);
      if (err instanceof InvalidCurveError) return c.json({ error: "invalid_input", field: "points" }, 400);
      throw err;
    }
    return c.json({ ...(await fan.state()), canControl: true });
  });

  // SYS-6：釋放記憶體。看得到狀態的人都看得到按鈕狀態；按下需要「釋放記憶體」權限。
  app.get("/server-status/memory", requirePermission("system.server.view"), async (c) => {
    if (!memory) return c.json({ supported: false });
    return c.json({ ...(await memory.state()), canRelease: c.get("access").permissions.has("system.server.memory") });
  });

  app.post("/server-status/memory/release", requirePermission("system.server.memory"), async (c) => {
    if (!memory) return c.json({ error: "memory_unavailable" }, 503);
    try {
      const result = await memory.release();
      return c.json({ ...result, state: await memory.state() });
    } catch (err) {
      if (err instanceof MemoryCooldownError) return c.json({ error: "memory_cooldown", retryAfter: err.retryAfter }, 429);
      throw err;
    }
  });

  return app;
}
