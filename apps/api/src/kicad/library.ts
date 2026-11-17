// KiCad 元件庫的解析（PRJ-12、ADR 0037）：從 .kicad_sym 取出元件（符號）清單與屬性，
// 並為單一元件組出可獨立預覽的 .kicad_sym、對應的封裝（.kicad_mod）與 3D 模型檔。
// 符號庫以 kiutils（Python、GPL-3.0，ADR 0038）解析；kiutils 不可用或解析失敗時退回下面自寫的括號解析器。
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface SymbolEntry {
  name: string;
  /** 這個符號完整的原始文字（含子單元）。 */
  raw: string;
  parent: string | null;
  properties: Record<string, string>;
}

export interface SymbolLibrary {
  /** 檔案開頭到第一個符號之前（version、generator…），組單一符號檔時沿用。 */
  header: string;
  symbols: Map<string, SymbolEntry>;
}

/** 找出 [start, end) 範圍內最上層、括號平衡的表達式區間（正確處理字串裡的括號與跳脫）。 */
function topLevelForms(src: string, start: number, end: number): [number, number][] {
  const out: [number, number][] = [];
  let depth = 0;
  let formStart = -1;
  let inString = false;
  for (let i = start; i < end; i++) {
    const ch = src[i]!;
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "(") {
      if (depth === 0) formStart = i;
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth === 0 && formStart >= 0) {
        out.push([formStart, i + 1]);
        formStart = -1;
      }
      if (depth < 0) depth = 0;
    }
  }
  return out;
}

const unescape = (s: string) => s.replace(/\\(["\\])/g, "$1");
const STRING = '"((?:[^"\\\\]|\\\\.)*)"';

export function parseSymbolLibrary(src: string): SymbolLibrary {
  const [root] = topLevelForms(src, 0, src.length);
  const symbols = new Map<string, SymbolEntry>();
  if (!root) return { header: "", symbols };
  const children = topLevelForms(src, root[0] + 1, root[1] - 1);
  let headerEnd = root[1] - 1;
  for (const [s, e] of children) {
    const raw = src.slice(s, e);
    const named = new RegExp(`^\\(symbol\\s+${STRING}`).exec(raw);
    if (!named) continue;
    if (headerEnd === root[1] - 1) headerEnd = s;
    const name = unescape(named[1]!);
    const properties: Record<string, string> = {};
    let parent: string | null = null;
    // 符號內的直接子表達式：property 與 extends（子單元 symbol "名稱_0_1" 不用看）。
    for (const [cs, ce] of topLevelForms(src, s + 1, e - 1)) {
      const form = src.slice(cs, ce);
      const prop = new RegExp(`^\\(property\\s+${STRING}\\s+${STRING}`).exec(form);
      if (prop) properties[unescape(prop[1]!)] = unescape(prop[2]!);
      const ext = new RegExp(`^\\(extends\\s+${STRING}`).exec(form);
      if (ext) parent = unescape(ext[1]!);
    }
    symbols.set(name, { name, raw, parent, properties });
  }
  return { header: src.slice(root[0], headerEnd).trimEnd(), symbols };
}

const KIUTILS_SCRIPT = fileURLToPath(new URL("../../scripts/kiutils_symbols.py", import.meta.url));
const PYTHON = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");

/** 以 kiutils 解析符號庫；失敗（沒有 Python、沒裝 kiutils、不認得的格式）丟例外。 */
function runKiutils(src: string): Promise<SymbolLibrary> {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [KIUTILS_SCRIPT], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), 30_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`kiutils exit ${code}: ${err.slice(-300)}`));
      try {
        const data = JSON.parse(out) as { header: string; symbols: SymbolEntry[] };
        resolve({ header: data.header, symbols: new Map(data.symbols.map((s) => [s.name, s])) });
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(src);
  });
}

/** 解析符號庫：優先 kiutils，失敗退回自寫解析器。 */
export async function loadSymbolLibrary(src: string): Promise<SymbolLibrary> {
  const own = parseSymbolLibrary(src);
  try {
    const lib = await runKiutils(src);
    // kiutils 重新輸出的符號文字會丟掉它不認得的新版語法（腳位、圖形），所以符號文字一律用原檔逐字內容；
    // kiutils 只負責名稱、父符號與屬性。
    for (const [name, entry] of lib.symbols) {
      const original = own.symbols.get(name);
      if (original) entry.raw = original.raw;
    }
    if (own.header) lib.header = own.header;
    return lib;
  } catch {
    return own;
  }
}

/** 一個元件的屬性：衍生符號（extends）沒有寫的屬性沿用父符號的。 */
export function symbolProperties(lib: SymbolLibrary, name: string) {
  const out: Record<string, string> = {};
  const chain: SymbolEntry[] = [];
  for (let cur = lib.symbols.get(name), n = 0; cur && n < 8; cur = cur.parent ? lib.symbols.get(cur.parent) : undefined, n++) chain.unshift(cur);
  for (const entry of chain) Object.assign(out, entry.properties);
  return out;
}

/** 元件與它的父符號（衍生符號 extends），父在前。 */
function symbolChain(lib: SymbolLibrary, name: string) {
  const parts: SymbolEntry[] = [];
  for (let cur = lib.symbols.get(name), n = 0; cur && n < 8; cur = cur.parent ? lib.symbols.get(cur.parent) : undefined, n++) parts.unshift(cur);
  return parts;
}

/** 單一元件的獨立 .kicad_sym（衍生符號要連同父符號一起）。 */
export function standaloneSymbol(lib: SymbolLibrary, name: string): string | null {
  const parts = symbolChain(lib, name);
  return parts.length === 0 ? null : `${lib.header}\n  ${parts.map((p) => p.raw).join("\n  ")}\n)\n`;
}

const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const SCH_UUID = "00000000-0000-4000-8000-000000000001";

/** 符號圖形的範圍（腳位尖端與線條座標，不含欄位文字的位置）；用來決定紙張大小。 */
export function symbolExtent(raws: string[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const raw of raws) {
    // 去掉符號最上層的 property（欄位文字的位置不是圖形）。
    let body = raw;
    for (const [s, e] of [...topLevelForms(raw, 1, raw.length - 1)].reverse()) if (raw.startsWith("(property", s)) body = body.slice(0, s) + body.slice(e);
    for (const m of body.matchAll(/\((?:at|start|end|mid|center|xy)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)) {
      const x = Number(m[1]);
      const y = Number(m[2]);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : { minX: -5, maxX: 5, minY: -5, maxY: 5 };
}

/**
 * 把單一元件包成只有一個符號的最小 .kicad_sch。KiCanvas 不能開單獨的 .kicad_sym（unknown file type），
 * 但能畫原理圖；符號放在 lib_symbols 裡，再放一個實例。
 */
export function symbolSchematic(lib: SymbolLibrary, name: string): string | null {
  const chain = symbolChain(lib, name);
  if (chain.length === 0) return null;
  const props = symbolProperties(lib, name);
  const ref = `${(props.Reference ?? "U").replace(/\?+$/, "")}?`;
  // 紙張依符號大小訂（單位 mm），符號放在中間偏左、欄位文字在右邊；前端搭配空白的圖框檔（沒有邊框與標題欄），KiCanvas 會剛好把符號放滿畫面。
  const ext = symbolExtent(chain.map((p) => p.raw));
  const w = ext.maxX - ext.minX;
  const h = ext.maxY - ext.minY;
  const pageW = Math.ceil(Math.max(w * 1.3 + 40, 56));
  const pageH = Math.ceil(Math.max(h * 1.3 + 20, 36));
  const cx = pageW / 2 - 8;
  const cy = pageH / 2;
  // 圖庫座標 y 朝上、原理圖 y 朝下。
  const atX = +(cx - (ext.minX + ext.maxX) / 2).toFixed(2);
  const atY = +(cy + (ext.minY + ext.maxY) / 2).toFixed(2);
  const labelX = +(cx + w / 2 + 3).toFixed(2);
  const label = (key: string, value: string, y: number) => `    (property ${quote(key)} ${quote(value)} (at ${labelX} ${y.toFixed(2)} 0) (effects (font (size 1.27 1.27)) (justify left)))`;
  return `(kicad_sch
  (version 20250114)
  (generator "supergrid")
  (generator_version "1")
  (uuid "${SCH_UUID}")
  (paper "User" ${pageW} ${pageH})
  (lib_symbols
    ${chain.map((p) => p.raw).join("\n    ")}
  )
  (symbol
    (lib_id ${quote(name)})
    (at ${atX} ${atY} 0)
    (unit 1)
    (exclude_from_sim no)
    (in_bom yes)
    (on_board yes)
    (dnp no)
    (uuid "00000000-0000-4000-8000-000000000002")
${label("Reference", ref, cy - 3)}
${label("Value", props.Value ?? name, cy + 3)}
  )
  (sheet_instances (path "/" (page "1")))
)
`;
}

const BOARD_LAYERS =
  '(layers (0 "F.Cu" signal) (31 "B.Cu" signal) (32 "B.Adhes" user "B.Adhesive") (33 "F.Adhes" user "F.Adhesive") (34 "B.Paste" user) (35 "F.Paste" user) (36 "B.SilkS" user "B.Silkscreen") (37 "F.SilkS" user "F.Silkscreen") (38 "B.Mask" user) (39 "F.Mask" user) (40 "Dwgs.User" user "User.Drawings") (41 "Cmts.User" user "User.Comments") (42 "Eco1.User" user "User.Eco1") (43 "Eco2.User" user "User.Eco2") (44 "Edge.Cuts" user) (45 "Margin" user) (46 "B.CrtYd" user "B.Courtyard") (47 "F.CrtYd" user "F.Courtyard") (48 "B.Fab" user) (49 "F.Fab" user))';

/**
 * 把單一封裝（.kicad_mod）包成只有一個封裝的最小 .kicad_pcb，理由同 symbolSchematic：KiCanvas 不能開 .kicad_mod。
 * 同時支援新格式 `(footprint "名稱" …)` 與舊格式 `(module 名稱 …)`（EasyEDA 匯出的封裝）。
 */
export function footprintBoard(mod: string): string | null {
  const text = mod.trimStart();
  const head = /^\(\s*(?:footprint|module)\s+("(?:[^"\\]|\\.)*"|[^\s()]+)/.exec(text);
  if (!head) return null;
  const name = head[1]!.startsWith('"') ? head[1]! : quote(head[1]!);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const m of text.matchAll(/\((?:at|start|end|center|xy)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)) {
    const x = Number(m[1]);
    const y = Number(m[2]);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) [minX, maxX, minY, maxY] = [-5, 5, -5, 5];
  const pageW = Math.ceil(Math.max(maxX - minX + 10, 20));
  const pageH = Math.ceil(Math.max(maxY - minY + 10, 20));
  const atX = +(pageW / 2 - (minX + maxX) / 2).toFixed(3);
  const atY = +(pageH / 2 - (minY + maxY) / 2).toFixed(3);
  return `(kicad_pcb
  (version 20240108)
  (generator "supergrid")
  (generator_version "1")
  (general (thickness 1.6))
  (paper "User" ${pageW} ${pageH})
  ${BOARD_LAYERS}
  (setup (pad_to_mask_clearance 0))
  (footprint ${name}
    (at ${atX} ${atY})${text.slice(head[0].length)}
)
`;
}

/** 以符號的 Footprint 屬性（`庫名:封裝名`）找 .kicad_mod 檔；找不到回傳 null。 */
export function findFootprintFile(paths: string[], footprintProp: string | undefined) {
  const name = (footprintProp ?? "").split(":").pop()?.trim().toLowerCase();
  if (!name) return null;
  return paths.find((p) => p.toLowerCase().endsWith(".kicad_mod") && (p.split("/").pop() ?? "").toLowerCase() === `${name}.kicad_mod`) ?? null;
}

const MODEL_EXTS = ["wrl", "step", "stp"] as const;

/** 封裝檔裡的 3D 模型：取 (model "路徑") 的檔名，在檔案清單裡找同名（副檔名不同也算）的模型；WRL 載入最快，優先。 */
export function findModelFile(footprintText: string, paths: string[]) {
  const ref = /\(model\s+"((?:[^"\\]|\\.)*)"/.exec(footprintText)?.[1];
  if (!ref) return null;
  const base = (ref.replace(/\\/g, "/").split("/").pop() ?? "").toLowerCase();
  const stem = base.replace(/\.[^.]+$/, "");
  const candidates = paths.filter((p) => MODEL_EXTS.some((e) => p.toLowerCase().endsWith(`.${e}`)));
  const exact = candidates.find((p) => (p.split("/").pop() ?? "").toLowerCase() === base);
  const sameStem = candidates.filter((p) => (p.split("/").pop() ?? "").toLowerCase().replace(/\.[^.]+$/, "") === stem);
  const rank = (p: string) => MODEL_EXTS.findIndex((e) => p.toLowerCase().endsWith(`.${e}`));
  const best = [...sameStem].sort((a, b) => rank(a) - rank(b))[0];
  return best ?? exact ?? null;
}
