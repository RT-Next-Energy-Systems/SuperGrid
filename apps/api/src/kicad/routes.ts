// KiCad 元件庫專案（PRJ-12、ADR 0037）：由專案綁定的元件庫 repo 解析元件清單，並提供符號、封裝與 3D 模型的預覽資料。
// 檔案由後端向 GitHub 取得並快取（ADR 0006），瀏覽器不直連 GitHub；只提供清單裡真的存在的檔案。
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { repos } from "../db/schema.js";
import { GitHubError } from "../github/client.js";
import { GitHubDisabledError, type GitHubService } from "../github/service.js";
import { registerCache } from "../maintenance/memory.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import { findFootprintFile, findModelFile, footprintSvg, loadSymbolLibrary, standaloneSymbol, symbolProperties, symbolSvg, type SymbolLibrary } from "./library.js";

const LIBRARY_FILE = /\.(kicad_sym|kicad_mod|step|stp|wrl)$/i;
const LISTING_TTL_MS = 60_000;
const MAX_MODEL_BYTES = 40 * 1024 * 1024;

interface Loaded {
  sha: string;
  paths: string[];
  sizes: Map<string, number>;
  lib: SymbolLibrary;
  repoId: string;
}

export function kicadLibraryRoutes(db: Db, github: GitHubService | undefined) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));

  const cache = new Map<string, { at: number; data: Loaded }>();
  const parsed = new Map<string, SymbolLibrary>();
  // 繪好的 SVG 依 repo 版本快取（同一版本的元件庫不會變）。
  const svgs = new Map<string, string>();
  registerCache({ name: "kicad.listing", size: () => cache.size, clear: () => cache.clear() });
  registerCache({ name: "kicad.parsed", size: () => parsed.size, clear: () => parsed.clear() });
  registerCache({ name: "kicad.svg", size: () => svgs.size, clear: () => svgs.clear() });
  const remember = (key: string, svg: string) => {
    svgs.set(key, svg);
    if (svgs.size > 300) svgs.delete(svgs.keys().next().value!);
    return svg;
  };
  const svgResponse = (svg: string) =>
    new Response(svg, {
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
        // SVG 只當圖片顯示；即使被直接開啟也不執行任何腳本或載入外部資源。
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });

  async function load(projectId: string): Promise<Loaded | "not_special" | "no_repo"> {
    const [repo] = await db.select().from(repos).where(eq(repos.projectId, projectId));
    if (!repo) return "no_repo";
    const hit = cache.get(repo.id);
    if (hit && Date.now() - hit.at < LISTING_TTL_MS) return hit.data;
    const listed = await github!.listFiles(repo, (path) => LIBRARY_FILE.test(path));
    const paths = listed.files.map((f) => f.path);
    const symFiles = paths.filter((p) => p.toLowerCase().endsWith(".kicad_sym"));
    const key = `${repo.id}:${listed.sha}`;
    let lib = parsed.get(key);
    if (!lib) {
      // 多個符號庫檔案時合併成一個清單（名稱重複以前面的為準）；單一符號檔預覽時 header 用第一個檔案的。
      const merged: SymbolLibrary = { header: "", symbols: new Map() };
      for (const file of symFiles) {
        const one = loadSymbolLibrary((await github!.readFileAt(repo, listed.sha, file)).toString("utf8"));
        if (!merged.header) merged.header = one.header;
        for (const [name, entry] of one.symbols) if (!merged.symbols.has(name)) merged.symbols.set(name, entry);
      }
      lib = merged;
      parsed.set(key, lib);
      if (parsed.size > 4) parsed.delete(parsed.keys().next().value!);
    }
    const data: Loaded = { sha: listed.sha, paths, sizes: new Map(listed.files.map((f) => [f.path, f.size])), lib, repoId: repo.id };
    cache.set(repo.id, { at: Date.now(), data });
    return data;
  }

  /** 檢查：是 KiCad 元件庫專案、GitHub 可用，然後載入元件庫。 */
  async function withLibrary(c: any, run: (data: Loaded, repo: typeof repos.$inferSelect) => Promise<Response>) {
    const project = c.get("project").project;
    if (project.kind !== "kicad_library") return c.json({ error: "not_found" }, 404);
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    try {
      const loaded = await load(project.id);
      if (loaded === "no_repo" || loaded === "not_special") return c.json({ error: "not_found" }, 404);
      const [repo] = await db.select().from(repos).where(eq(repos.id, loaded.repoId));
      return await run(loaded, repo!);
    } catch (err) {
      if (err instanceof GitHubDisabledError) return c.json({ error: "github_unavailable" }, 503);
      if (err instanceof GitHubError) return c.json({ error: err.status === 404 ? "github_app_not_installed" : "github_error", status: err.status }, 502);
      throw err;
    }
  }

  // 元件清單：名稱、數值、說明、封裝、資料手冊。衍生符號沿用父符號的屬性。
  app.get("/", (c) =>
    withLibrary(c, async (data) => {
      const components = [...data.lib.symbols.keys()]
        .map((name) => {
          const p = symbolProperties(data.lib, name);
          return { name, value: p.Value ?? "", description: p.Description ?? "", footprint: p.Footprint ?? "", datasheet: p.Datasheet && p.Datasheet !== "~" ? p.Datasheet : "" };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return c.json({ sha: data.sha, components });
    }),
  );

  // 單一元件：屬性、單元數、封裝與 3D 模型檔的路徑。符號與封裝的圖由 /symbol.svg、/footprint.svg 提供，模型檔由 /model 下載。
  app.get("/part", (c) =>
    withLibrary(c, async (data, repo) => {
      const name = c.req.query("name") ?? "";
      if (!data.lib.symbols.has(name)) return c.json({ error: "not_found" }, 404);
      const properties = symbolProperties(data.lib, name);
      const footprintPath = findFootprintFile(data.paths, properties.Footprint);
      const footprint = footprintPath ? (await github!.readFileAt(repo, data.sha, footprintPath)).toString("utf8") : null;
      // 封裝沒有寫模型時，退回符號上的 3D_Model_Hint（RTnexen 元件庫的慣例）。
      const hint = properties["3D_Model_Hint"] ? `(model "${properties["3D_Model_Hint"]}"` : "";
      const modelPath = findModelFile(footprint ?? "", data.paths) ?? (hint ? findModelFile(hint, data.paths) : null);
      return c.json({
        name,
        sha: data.sha,
        properties,
        units: symbolSvg(data.lib, name)?.units ?? 1,
        footprint: footprintPath ? { path: footprintPath, name: footprintPath.split("/").pop() ?? footprintPath } : null,
        model: modelPath ? { path: modelPath, name: modelPath.split("/").pop(), ext: modelPath.split(".").pop()!.toLowerCase(), size: data.sizes.get(modelPath) ?? 0 } : null,
      });
    }),
  );

  const theme = (c: any) => (c.req.query("theme") === "dark" ? "dark" : "light");

  // 符號圖（SVG）：?name=&unit=&theme=light|dark
  app.get("/symbol.svg", (c) =>
    withLibrary(c, async (data) => {
      const name = c.req.query("name") ?? "";
      const unit = Number(c.req.query("unit") ?? 1) || 1;
      const key = `${data.repoId}:${data.sha}:sym:${name}:${unit}:${theme(c)}`;
      const hit = svgs.get(key);
      if (hit) return svgResponse(hit);
      const out = symbolSvg(data.lib, name, { unit, theme: theme(c) });
      if (!out) return c.json({ error: "not_found" }, 404);
      return svgResponse(remember(key, out.svg));
    }),
  );

  // 封裝圖（SVG）：依元件的 Footprint 屬性找 .kicad_mod。
  app.get("/footprint.svg", (c) =>
    withLibrary(c, async (data, repo) => {
      const name = c.req.query("name") ?? "";
      if (!data.lib.symbols.has(name)) return c.json({ error: "not_found" }, 404);
      const path = findFootprintFile(data.paths, symbolProperties(data.lib, name).Footprint);
      if (!path) return c.json({ error: "not_found" }, 404);
      const key = `${data.repoId}:${data.sha}:fp:${path}`;
      const hit = svgs.get(key);
      if (hit) return svgResponse(hit);
      const svg = footprintSvg((await github!.readFileAt(repo, data.sha, path)).toString("utf8"));
      if (!svg) return c.json({ error: "not_found" }, 404);
      return svgResponse(remember(key, svg));
    }),
  );

  // 原始檔下載：kind=symbol 給單一元件的 .kicad_sym，kind=footprint 給對應的 .kicad_mod。
  app.get("/source", (c) =>
    withLibrary(c, async (data, repo) => {
      const name = c.req.query("name") ?? "";
      const kind = c.req.query("kind");
      const safe = name.replace(/[^\w.+-]+/g, "_");
      const download = (body: string, file: string) =>
        new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${file}"`, "x-content-type-options": "nosniff" } });
      if (kind === "symbol") {
        const text = standaloneSymbol(data.lib, name);
        return text ? download(text, `${safe}.kicad_sym`) : c.json({ error: "not_found" }, 404);
      }
      if (kind === "footprint" && data.lib.symbols.has(name)) {
        const path = findFootprintFile(data.paths, symbolProperties(data.lib, name).Footprint);
        if (path) return download((await github!.readFileAt(repo, data.sha, path)).toString("utf8"), (path.split("/").pop() ?? "footprint.kicad_mod").replace(/[^\w.+-]+/g, "_"));
      }
      return c.json({ error: "not_found" }, 404);
    }),
  );

  // 3D 模型檔：只提供元件庫檔案清單裡的 .step/.stp/.wrl，不接受任意路徑。
  app.get("/model", (c) =>
    withLibrary(c, async (data, repo) => {
      const path = c.req.query("path") ?? "";
      if (!/\.(step|stp|wrl)$/i.test(path) || !data.paths.includes(path)) return c.json({ error: "not_found" }, 404);
      if ((data.sizes.get(path) ?? 0) > MAX_MODEL_BYTES) return c.json({ error: "invalid_input" }, 400);
      const body = await github!.readFileAt(repo, data.sha, path);
      return new Response(new Uint8Array(body), { headers: { "content-type": "application/octet-stream", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
    }),
  );

  return app;
}
