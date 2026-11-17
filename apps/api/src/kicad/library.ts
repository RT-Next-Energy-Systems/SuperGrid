// KiCad 元件庫的解析與預覽（PRJ-12、ADR 0037、ADR 0039）：從 .kicad_sym 取出元件（符號）清單與屬性，
// 把符號與封裝畫成 SVG（render.ts），並找出對應的封裝（.kicad_mod）與 3D 模型檔。
// 解析用 kicadts（tscircuit，MIT）：支援 KiCad 6 到 10 與舊的 (module …) 封裝，往返輸出不丟資料（以 RTnexen 元件庫實測）。
// kicadts 解析失敗時，退回自寫的括號掃描器，元件清單仍可用。
import { parseKicadMod, parseKicadSym } from "kicadts";
import { renderFootprintSvg, renderSymbolSvg, symbolUnits, type Theme } from "./render.js";
import { type SList, child, children, parseSexpr, str, tok } from "./sexpr.js";

export interface SymbolEntry {
  name: string;
  /** 這個符號的完整文字（含子單元）；kicadts 正規化後的內容，解析失敗時是原檔逐字內容。 */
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

/** 從符號樹讀出名稱、父符號與屬性。 */
function entryFromTree(tree: SList, raw: string): SymbolEntry {
  const properties: Record<string, string> = {};
  for (const p of children(tree, "property")) properties[str(p[1])] = str(p[2]);
  const ext = child(tree, "extends");
  return { name: str(tree[1]), raw, parent: ext ? str(ext[1]) : null, properties };
}

/** 退回用的解析：只找平衡括號，符號文字是原檔逐字內容。 */
export function parseSymbolLibrary(src: string): SymbolLibrary {
  const [root] = topLevelForms(src, 0, src.length);
  const symbols = new Map<string, SymbolEntry>();
  if (!root) return { header: "", symbols };
  let headerEnd = root[1] - 1;
  for (const [s, e] of topLevelForms(src, root[0] + 1, root[1] - 1)) {
    const raw = src.slice(s, e);
    if (!/^\(symbol\s+"/.test(raw)) continue;
    if (headerEnd === root[1] - 1) headerEnd = s;
    const tree = parseSexpr(raw)[0];
    if (!tree) continue;
    const entry = entryFromTree(tree, raw);
    symbols.set(entry.name, entry);
  }
  return { header: src.slice(root[0], headerEnd).trimEnd(), symbols };
}

/** 解析符號庫：kicadts 優先，失敗退回自寫解析器。 */
export function loadSymbolLibrary(src: string): SymbolLibrary {
  const own = parseSymbolLibrary(src);
  try {
    const parsed = parseKicadSym(src);
    const symbols = new Map<string, SymbolEntry>();
    for (const sym of parsed.symbols) {
      const raw = sym.getString();
      const tree = parseSexpr(raw)[0];
      if (!tree) continue;
      const entry = entryFromTree(tree, raw);
      if (entry.name && !symbols.has(entry.name)) symbols.set(entry.name, entry);
    }
    if (symbols.size === 0 && own.symbols.size > 0) return own;
    return { header: own.header, symbols };
  } catch {
    return own;
  }
}

/** 元件與它的父符號（衍生符號 extends），父在前。 */
function symbolChain(lib: SymbolLibrary, name: string) {
  const parts: SymbolEntry[] = [];
  for (let cur = lib.symbols.get(name), n = 0; cur && n < 8; cur = cur.parent ? lib.symbols.get(cur.parent) : undefined, n++) parts.unshift(cur);
  return parts;
}

/** 一個元件的屬性：衍生符號（extends）沒有寫的屬性沿用父符號的。 */
export function symbolProperties(lib: SymbolLibrary, name: string) {
  const out: Record<string, string> = {};
  for (const entry of symbolChain(lib, name)) Object.assign(out, entry.properties);
  return out;
}

/** 單一元件的獨立 .kicad_sym（衍生符號要連同父符號一起），供下載。 */
export function standaloneSymbol(lib: SymbolLibrary, name: string): string | null {
  const parts = symbolChain(lib, name);
  const header = lib.header || '(kicad_symbol_lib\n  (version 20241209)\n  (generator "supergrid")';
  return parts.length === 0 ? null : `${header}\n  ${parts.map((p) => p.raw).join("\n  ")}\n)\n`;
}

/** 符號的 SVG 與單元數。衍生符號的圖形來自最上層的父符號，屬性用自己的（沒寫的沿用父符號）。 */
export function symbolSvg(lib: SymbolLibrary, name: string, opts: { unit?: number; theme?: Theme } = {}) {
  const chain = symbolChain(lib, name);
  if (chain.length === 0) return null;
  const trees = chain.map((p) => parseSexpr(p.raw)[0]).filter((t): t is SList => !!t);
  const graphics = trees[0];
  const own = trees[trees.length - 1];
  if (!graphics || !own) return null;
  // 屬性合併：把父符號的屬性放前面，自己的覆寫在後（render 以後出現的為準）。
  const merged: SList = [...own.slice(0, 2), ...trees.flatMap((t) => children(t, "property")), ...own.slice(2).filter((n) => tok(n) !== "property")];
  const units = symbolUnits(graphics);
  const unit = Math.min(Math.max(1, Math.floor(opts.unit ?? 1)), units);
  return { svg: renderSymbolSvg(merged, graphics, { unit, theme: opts.theme }), units };
}

/** 封裝檔的 SVG；認不得的內容回傳 null。kicadts 會把舊的 (module …) 升級成 footprint。 */
export function footprintSvg(mod: string): string | null {
  let tree: SList | undefined;
  try {
    tree = parseSexpr(parseKicadMod(mod).getString())[0];
  } catch {
    tree = parseSexpr(mod)[0];
  }
  if (!tree || !["footprint", "module"].includes(tok(tree) ?? "")) return null;
  return renderFootprintSvg(tree);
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
