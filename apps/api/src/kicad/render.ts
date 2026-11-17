// KiCad 符號與封裝的 SVG 繪製（PRJ-12、ADR 0039）。檔案先由 kicadts 解析並正規化（KiCad 6 到 10、舊的 (module …) 格式），
// 再由這裡讀樹畫成 SVG：伺服器端產生、純文字、可快取，瀏覽器只當圖片顯示（<img>，不執行任何內容）。
// 繪製規則對照 KiCad 本身（kicad-cli sym/fp export svg）：符號的 y 軸朝上、PCB 的 y 軸朝下，角度逆時針為正。
import { type SList, child, children, flag, num, nums, str, tok } from "./sexpr.js";

export type Theme = "light" | "dark";

const SYMBOL_COLORS = {
  light: { background: "#FFFFFF", outline: "#840000", body: "#FFFFC2", pin: "#840000", pinName: "#006464", pinNumber: "#A90000", reference: "#006464", value: "#006464", field: "#840084", text: "#840000" },
  dark: { background: "#1E1F22", outline: "#E2685F", body: "#3B3824", pin: "#E2685F", pinName: "#4CC9C9", pinNumber: "#F09A8F", reference: "#4CC9C9", value: "#4CC9C9", field: "#D27BD2", text: "#E2685F" },
} as const;

// KiCad 預設 PCB 配色（深色底，兩種主題都用；PCB 檢視慣例是深色）。
const PCB_COLORS: Record<string, string> = {
  background: "#001023",
  "F.Cu": "#C83434",
  "B.Cu": "#4D7FC4",
  pth: "#E3B72E",
  hole: "#0B0E12",
  holeEdge: "#8A8F96",
  "F.SilkS": "#F2EDA1",
  "B.SilkS": "#E8B2A7",
  "F.Fab": "#AFAFAF",
  "B.Fab": "#585D84",
  "F.CrtYd": "#FF26E2",
  "B.CrtYd": "#26E9FF",
  "Edge.Cuts": "#D0D2CD",
  "Dwgs.User": "#C2C2C2",
  "Cmts.User": "#5965B4",
  "Eco1.User": "#B4DBD2",
  "Eco2.User": "#D8C852",
  "Margin": "#FF26E2",
  user: "#A0A0A0",
  padNumber: "#FFFFFF",
  keepout: "#C83434",
};

// 繪製順序（先畫的在下面）；不在清單裡的圖層（防焊、錫膏）不畫，與 KiCad 封裝編輯器的預設可見圖層一致。
const PCB_ORDER = ["B.CrtYd", "B.Fab", "B.SilkS", "B.Cu", "Edge.Cuts", "Margin", "Dwgs.User", "Cmts.User", "Eco1.User", "Eco2.User", "user", "F.CrtYd", "F.Fab", "keepout", "pads", "F.SilkS", "padNumbers"];

const DEFAULT_LINE = 0.1524; // KiCad 原理圖的預設線寬（6 mil）
const FONT = "'Noto Sans','Segoe UI','Helvetica Neue',Arial,sans-serif";
const FONT_SCALE = 1.45; // KiCad 字高（約為大寫字母高度）→ SVG font-size；對照 kicad-cli 輸出調整
const CHAR_W = 0.6; // 估算字寬（相對 font-size），用於計算邊界

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const f = (n: number) => (Math.abs(n) < 1e-9 ? "0" : String(+n.toFixed(4)));

type HAlign = "start" | "middle" | "end";
type VAlign = "top" | "center" | "bottom";

/** 收集 SVG 片段與邊界。 */
class Canvas {
  minX = Infinity;
  minY = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;
  layers = new Map<string, string[]>();
  /** PCB 的字（KiCad 的筆畫字型較寬）比原理圖再大一些。 */
  constructor(readonly fontScale = FONT_SCALE) {}

  extend(x: number, y: number, pad = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.minX = Math.min(this.minX, x - pad);
    this.maxX = Math.max(this.maxX, x + pad);
    this.minY = Math.min(this.minY, y - pad);
    this.maxY = Math.max(this.maxY, y + pad);
  }

  add(layer: string, svg: string) {
    const list = this.layers.get(layer);
    if (list) list.push(svg);
    else this.layers.set(layer, [svg]);
  }

  /** 文字：(x, y) 是螢幕座標；angle 是螢幕上的逆時針角度。~{…} 是 KiCad 的上劃線語法。 */
  text(layer: string, x: number, y: number, content: string, height: number, angle: number, h: HAlign, v: VAlign, color: string, extra = "") {
    if (!content) return;
    const size = height * this.fontScale;
    const baseline = v === "top" ? "hanging" : v === "bottom" ? "alphabetic" : "central";
    const parts = content.split(/(~\{[^}]*\})/).filter(Boolean);
    const body = parts.map((p) => (p.startsWith("~{") ? `<tspan text-decoration="overline">${esc(p.slice(2, -1))}</tspan>` : esc(p))).join("");
    const plain = parts.map((p) => (p.startsWith("~{") ? p.slice(2, -1) : p)).join("");
    const rot = angle ? ` transform="rotate(${f(-angle)} ${f(x)} ${f(y)})"` : "";
    this.add(layer, `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" text-anchor="${h}" dominant-baseline="${baseline}" fill="${color}"${rot}${extra}>${body}</text>`);
    // 邊界：以估算的字寬與字高，依對齊與旋轉算四個角。
    const w = plain.length * size * CHAR_W;
    const x0 = h === "start" ? 0 : h === "middle" ? -w / 2 : -w;
    const y0 = v === "top" ? 0 : v === "center" ? -size / 2 : -size * 0.8;
    const rad = (-angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    for (const [dx, dy] of [
      [x0, y0],
      [x0 + w, y0],
      [x0, y0 + size],
      [x0 + w, y0 + size],
    ] as const)
      this.extend(x + dx * cos - dy * sin, y + dx * sin + dy * cos);
  }

  svg(order: string[], background: string | null, margin: number) {
    if (!Number.isFinite(this.minX)) [this.minX, this.minY, this.maxX, this.maxY] = [-5, -5, 5, 5];
    const x = this.minX - margin;
    const y = this.minY - margin;
    const w = this.maxX - this.minX + margin * 2;
    const h = this.maxY - this.minY + margin * 2;
    const scale = 20; // 預設以 1 mm = 20 px 呈現；前端可再縮放
    const body = order.flatMap((k) => this.layers.get(k) ?? []).join("\n");
    const bg = background ? `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${background}"/>\n` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}" font-family="${esc(FONT)}" stroke-linecap="round" stroke-linejoin="round">\n${bg}${body}\n</svg>\n`;
  }
}

/** 三點決定的圓弧 → SVG path（點已是螢幕座標）。三點共線時退回直線。 */
function arcPath(s: [number, number], m: [number, number], e: [number, number]) {
  const [ax, ay] = s;
  const [bx, by] = m;
  const [cx, cy] = e;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return { d: `M${f(ax)} ${f(ay)}L${f(cx)} ${f(cy)}`, cx: (ax + cx) / 2, cy: (ay + cy) / 2, r: 0 };
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const r = Math.hypot(ax - ux, ay - uy);
  const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const a1 = Math.atan2(ay - uy, ax - ux);
  const span = norm(Math.atan2(cy - uy, cx - ux) - a1);
  const toMid = norm(Math.atan2(by - uy, bx - ux) - a1);
  const sweep = toMid < span ? 1 : 0;
  const arc = sweep ? span : 2 * Math.PI - span;
  return { d: `M${f(ax)} ${f(ay)}A${f(r)} ${f(r)} 0 ${arc > Math.PI ? 1 : 0} ${sweep} ${f(cx)} ${f(cy)}`, cx: ux, cy: uy, r };
}

function rgba(node: SList | undefined): string | null {
  if (!node) return null;
  const [r, g, b, a] = nums(node, 4);
  if (!a) return null;
  return `rgba(${Math.round(r!)},${Math.round(g!)},${Math.round(b!)},${+a!.toFixed(3)})`;
}

function dash(type: string, w: number) {
  if (type === "dash") return ` stroke-dasharray="${f(w * 5)} ${f(w * 3)}"`;
  if (type === "dot") return ` stroke-dasharray="${f(w * 0.01)} ${f(w * 2.5)}"`;
  if (type === "dash_dot") return ` stroke-dasharray="${f(w * 5)} ${f(w * 2)} ${f(w * 0.01)} ${f(w * 2)}"`;
  if (type === "dash_dot_dot") return ` stroke-dasharray="${f(w * 5)} ${f(w * 2)} ${f(w * 0.01)} ${f(w * 2)} ${f(w * 0.01)} ${f(w * 2)}"`;
  return "";
}

/** 文字是否隱藏：KiCad 8 起在 property 上 `(hide yes)`，之前在 effects 裡。 */
const hidden = (node: SList) => flag(node, "hide") || flag(child(node, "effects"), "hide");

function textStyle(node: SList | undefined) {
  const effects = child(node, "effects");
  const font = child(effects, "font");
  const size = child(font, "size");
  const justify = child(effects, "justify");
  const words = (justify ?? []).slice(1).map(str);
  const h: HAlign = words.includes("left") ? "start" : words.includes("right") ? "end" : "middle";
  const v: VAlign = words.includes("top") ? "top" : words.includes("bottom") ? "bottom" : "center";
  return { height: num(size?.[1], 1.27), h, v, mirror: words.includes("mirror"), bold: flag(font, "bold"), italic: flag(font, "italic") };
}

const fontExtra = (s: { bold: boolean; italic: boolean }) => `${s.bold ? ' font-weight="bold"' : ""}${s.italic ? ' font-style="italic"' : ""}`;

/** 讓文字保持可讀（KiCad 的「保持正向」）：90° 以上翻回來。 */
function upright(angle: number) {
  let a = ((angle % 360) + 360) % 360;
  if (a > 90 && a <= 270) a -= 180;
  return a;
}

// ───────────────────────────── 符號 ─────────────────────────────

/** 子單元名稱 `名稱_單元_樣式`（0 代表所有單元／樣式共用）。 */
function unitOf(sub: SList, base: string) {
  const name = str(sub[1]);
  const m = /_(\d+)_(\d+)$/.exec(name);
  if (!m || !name.startsWith(base)) return { unit: 0, style: 0 };
  return { unit: Number(m[1]), style: Number(m[2]) };
}

/** 符號有幾個單元（多單元元件，例如四運放）。 */
export function symbolUnits(graphics: SList) {
  const base = str(graphics[1]);
  return Math.max(1, ...children(graphics, "symbol").map((s) => unitOf(s, base).unit));
}

/**
 * 繪製一個符號。`sym` 提供屬性（Reference、Value…）；`graphics` 提供圖形與腳位
 * （衍生符號 extends 時是父符號，否則與 sym 相同）。只畫指定單元與一般樣式（非 De Morgan）。
 */
export function renderSymbolSvg(sym: SList, graphics: SList, opts: { unit?: number; theme?: Theme } = {}) {
  const c = SYMBOL_COLORS[opts.theme ?? "light"];
  const unit = opts.unit ?? 1;
  const canvas = new Canvas();
  const base = str(graphics[1]);
  const subs = children(graphics, "symbol").filter((s) => {
    const u = unitOf(s, base);
    return (u.unit === 0 || u.unit === unit) && (u.style === 0 || u.style === 1);
  });
  const pinNames = child(sym, "pin_names") ?? child(graphics, "pin_names");
  const pinNumbers = child(sym, "pin_numbers") ?? child(graphics, "pin_numbers");
  const nameOffset = pinNames && child(pinNames, "offset") ? num(child(pinNames, "offset")?.[1]) : 0.508;
  const showNames = !flag(pinNames, "hide");
  const showNumbers = !flag(pinNumbers, "hide");
  const P = (node: SList | undefined): [number, number] => [num(node?.[1]), -num(node?.[2])];

  const shapeAttrs = (node: SList) => {
    const stroke = child(node, "stroke");
    const width = num(child(stroke, "width")?.[1]) || DEFAULT_LINE;
    const strokeColor = rgba(child(stroke, "color")) ?? c.outline;
    const fill = child(node, "fill");
    const type = str(child(fill, "type")?.[1]) || "none";
    const fillColor = type === "outline" ? strokeColor : type === "background" ? c.body : type === "color" ? (rgba(child(fill, "color")) ?? c.body) : "none";
    return { width, attrs: `fill="${fillColor}" stroke="${strokeColor}" stroke-width="${f(width)}"${dash(str(child(stroke, "type")?.[1]), width)}` };
  };

  // 圖形：先畫有底色的（背景填色在最下面），再畫其他。
  const shapes: { fillFirst: boolean; draw: () => void }[] = [];
  for (const sub of subs) {
    for (let k = 1; k < sub.length; k++) {
      const node = sub[k] as SList;
      const t = tok(node);
      if (!t || t === "pin") continue;
      const fillType = str(child(child(node, "fill"), "type")?.[1]);
      shapes.push({
        fillFirst: fillType === "background",
        draw: () => {
          const { width, attrs } = shapeAttrs(node);
          if (t === "rectangle") {
            const [x1, y1] = P(child(node, "start"));
            const [x2, y2] = P(child(node, "end"));
            canvas.add("body", `<rect x="${f(Math.min(x1, x2))}" y="${f(Math.min(y1, y2))}" width="${f(Math.abs(x2 - x1))}" height="${f(Math.abs(y2 - y1))}" ${attrs}/>`);
            canvas.extend(x1, y1, width / 2);
            canvas.extend(x2, y2, width / 2);
          } else if (t === "polyline" || t === "bezier") {
            const pts = children(child(node, "pts"), "xy").map(P);
            if (pts.length < 2) return;
            for (const [x, y] of pts) canvas.extend(x, y, width / 2);
            if (t === "bezier" && pts.length === 4) {
              const [a, b, cc, d] = pts as [number, number][];
              canvas.add("body", `<path d="M${f(a![0])} ${f(a![1])}C${f(b![0])} ${f(b![1])} ${f(cc![0])} ${f(cc![1])} ${f(d![0])} ${f(d![1])}" ${attrs}/>`);
            } else canvas.add("body", `<polyline points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" ${attrs}/>`);
          } else if (t === "circle") {
            const [x, y] = P(child(node, "center"));
            const r = num(child(node, "radius")?.[1]);
            canvas.add("body", `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" ${attrs}/>`);
            canvas.extend(x, y, r + width / 2);
          } else if (t === "arc") {
            const s = P(child(node, "start"));
            const m = child(node, "mid") ? P(child(node, "mid")) : null;
            const e = P(child(node, "end"));
            if (!m) {
              canvas.add("body", `<line x1="${f(s[0])}" y1="${f(s[1])}" x2="${f(e[0])}" y2="${f(e[1])}" ${attrs}/>`);
              return;
            }
            const arc = arcPath(s, m, e);
            canvas.add("body", `<path d="${arc.d}" ${attrs}/>`);
            for (const [x, y] of [s, m, e]) canvas.extend(x, y, width / 2);
          } else if (t === "text") {
            if (hidden(node)) return;
            const at = child(node, "at");
            const [x, y] = P(at);
            // 圖庫的 text 角度以 0.1° 為單位（KiCad 的歷史格式）；也接受度。
            const raw = num(at?.[3]);
            const angle = upright(Math.abs(raw) > 360 || raw % 90 !== 0 ? raw / 10 : raw);
            const st = textStyle(node);
            canvas.text("text", x, y, str(node[1]), st.height, angle, st.h, st.v, c.text, fontExtra(st));
          } else if (t === "text_box") {
            const [x1, y1] = P(child(node, "start") ?? child(node, "at"));
            const [x2, y2] = child(node, "end") ? P(child(node, "end")) : [x1 + num(child(node, "size")?.[1]), y1 + num(child(node, "size")?.[2])];
            canvas.add("body", `<rect x="${f(Math.min(x1, x2))}" y="${f(Math.min(y1, y2))}" width="${f(Math.abs(x2 - x1))}" height="${f(Math.abs(y2 - y1))}" ${attrs}/>`);
            const st = textStyle(node);
            canvas.text("text", Math.min(x1, x2) + 0.5, Math.min(y1, y2) + 0.5, str(node[1]), st.height, 0, "start", "top", c.text, fontExtra(st));
            canvas.extend(x1, y1);
            canvas.extend(x2, y2);
          }
        },
      });
    }
  }
  for (const s of shapes.filter((x) => x.fillFirst)) s.draw();
  for (const s of shapes.filter((x) => !x.fillFirst)) s.draw();

  // 腳位
  for (const sub of subs) {
    for (const pin of children(sub, "pin")) {
      if (flag(pin, "hide")) continue;
      const style = str(pin[2]);
      const at = child(pin, "at");
      const [px, py] = P(at);
      const angle = num(at?.[3]);
      const len = num(child(pin, "length")?.[1]);
      const rad = (angle * Math.PI) / 180;
      const dx = Math.round(Math.cos(rad) * 1e6) / 1e6;
      const dy = -Math.round(Math.sin(rad) * 1e6) / 1e6; // 螢幕座標
      const ex = px + dx * len;
      const ey = py + dy * len;
      const nameNode = child(pin, "name");
      const numberNode = child(pin, "number");
      const nameSt = textStyle(nameNode);
      const numSt = textStyle(numberNode);
      const w = DEFAULT_LINE;
      // 圖形樣式：反相（圓圈）、時脈（三角形）。
      const inverted = style.includes("inverted");
      const clock = style.includes("clock");
      const bubble = numSt.height / 2;
      const lineEnd = inverted ? [ex - dx * bubble * 2, ey - dy * bubble * 2] : [ex, ey];
      if (len > 0) canvas.add("pins", `<line x1="${f(px)}" y1="${f(py)}" x2="${f(lineEnd[0]!)}" y2="${f(lineEnd[1]!)}" stroke="${c.pin}" stroke-width="${f(w)}"/>`);
      if (inverted) canvas.add("pins", `<circle cx="${f(ex - dx * bubble)}" cy="${f(ey - dy * bubble)}" r="${f(bubble)}" fill="none" stroke="${c.pin}" stroke-width="${f(w)}"/>`);
      if (clock) {
        const s = nameSt.height / 2;
        canvas.add("pins", `<polyline points="${f(ex - dy * s)},${f(ey + dx * s)} ${f(ex + dx * s)},${f(ey + dy * s)} ${f(ex + dy * s)},${f(ey - dx * s)}" fill="none" stroke="${c.pin}" stroke-width="${f(w)}"/>`);
      }
      canvas.extend(px, py, w);
      canvas.extend(ex, ey, w);

      // 文字：水平腳位文字水平，垂直腳位文字轉 90°（由下往上讀）。
      const horizontal = Math.abs(dx) > 0.5;
      const textAngle = horizontal ? 0 : 90;
      const upX = horizontal ? 0 : -1; // 文字座標系的「上方」在螢幕上的方向
      const upY = horizontal ? -1 : 0;
      const gap = 0.1016 + w; // KiCad：PIN_TEXT_MARGIN + 線寬
      const name = str(nameNode?.[1]);
      const number = str(numberNode?.[1]);
      const showName = showNames && name !== "" && name !== "~" && !hidden(nameNode ?? []);
      const showNumber = showNumbers && number !== "" && !hidden(numberNode ?? []);
      // 讀取方向（文字座標系的 +x）在螢幕上：水平是 (1,0)，垂直是 (0,-1)。
      const readsAlong = horizontal ? dx > 0 : dy < 0;
      const mx = (px + ex) / 2;
      const my = (py + ey) / 2;
      if (nameOffset > 0) {
        if (showName) canvas.text("pinText", ex + dx * nameOffset, ey + dy * nameOffset, name, nameSt.height, textAngle, readsAlong ? "start" : "end", "center", c.pinName);
        if (showNumber) canvas.text("pinText", mx + upX * gap, my + upY * gap, number, numSt.height, textAngle, "middle", "bottom", c.pinNumber);
      } else {
        if (showName) canvas.text("pinText", mx + upX * gap, my + upY * gap, name, nameSt.height, textAngle, "middle", "bottom", c.pinName);
        if (showNumber) canvas.text("pinText", mx - upX * gap, my - upY * gap, number, numSt.height, textAngle, "middle", "top", c.pinNumber);
      }
    }
  }

  // 欄位（Reference、Value 等沒有隱藏的屬性）
  const props = new Map<string, SList>();
  for (const p of children(graphics, "property")) props.set(str(p[1]), p);
  for (const p of children(sym, "property")) props.set(str(p[1]), p);
  for (const [key, p] of props) {
    if (hidden(p)) continue;
    let value = str(p[2]);
    if (!value) continue;
    if (key === "Reference") value = `${value.replace(/\?+$/, "")}?`;
    if (flag(p, "show_name")) value = `${key}: ${value}`;
    const at = child(p, "at");
    const [x, y] = P(at);
    const st = textStyle(p);
    const color = key === "Reference" ? c.reference : key === "Value" ? c.value : c.field;
    canvas.text("fields", x, y, value, st.height, upright(num(at?.[3])), st.h, st.v, color, fontExtra(st));
  }

  return canvas.svg(["body", "text", "pins", "pinText", "fields"], null, 1.27);
}

// ───────────────────────────── 封裝 ─────────────────────────────

function layerKey(name: string) {
  if (PCB_COLORS[name]) return name;
  if (name === "F.Silkscreen") return "F.SilkS";
  if (name === "B.Silkscreen") return "B.SilkS";
  if (name === "F.Courtyard") return "F.CrtYd";
  if (name === "B.Courtyard") return "B.CrtYd";
  if (name === "User.Drawings") return "Dwgs.User";
  if (name === "User.Comments") return "Cmts.User";
  if (/^User\.\d+$/.test(name)) return "user";
  return null; // 防焊、錫膏與內層不畫
}

/** 繪製一個封裝（.kicad_mod 的樹，根節點是 footprint）。 */
export function renderFootprintSvg(fp: SList) {
  const canvas = new Canvas(1.6);
  const P = (node: SList | undefined): [number, number] => [num(node?.[1]), num(node?.[2])];
  const strokeWidth = (node: SList) => num(child(child(node, "stroke"), "width")?.[1]) || num(child(node, "width")?.[1]) || 0.12;
  const reference = str(children(fp, "property").find((p) => str(p[1]) === "Reference")?.[2]) || str(children(fp, "fp_text").find((t) => str(t[1]) === "reference")?.[2]) || "REF**";
  const value = str(children(fp, "property").find((p) => str(p[1]) === "Value")?.[2]) || str(children(fp, "fp_text").find((t) => str(t[1]) === "value")?.[2]) || "";

  /** 線段類圖形（fp_* 或自訂焊墊裡的 gr_*）。`local` 是焊墊內的相對座標（不計入邊界）；`forceFill` 讓自訂焊墊的多邊形一律填滿。 */
  const graphic = (node: SList, color: string, local = false, forceFill = false) => {
    const t = (tok(node) ?? "").replace(/^(fp|gr)_/, "");
    const w = strokeWidth(node);
    const filled = forceFill || flag(node, "fill") || ["yes", "solid"].includes(str(child(node, "fill")?.[1])) || str(child(child(node, "fill"), "type")?.[1]) === "solid";
    const attrs = `fill="${filled ? color : "none"}" stroke="${color}" stroke-width="${f(w)}"${dash(str(child(child(node, "stroke"), "type")?.[1]), w)}`;
    const track = (pts: [number, number][], r = 0) => {
      if (!local) for (const [x, y] of pts) canvas.extend(x, y, r + w / 2);
    };
    if (t === "line") {
      const [x1, y1] = P(child(node, "start"));
      const [x2, y2] = P(child(node, "end"));
      track([
        [x1, y1],
        [x2, y2],
      ]);
      return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${attrs}/>`;
    }
    if (t === "rect") {
      const [x1, y1] = P(child(node, "start"));
      const [x2, y2] = P(child(node, "end"));
      track([
        [x1, y1],
        [x2, y2],
      ]);
      return `<rect x="${f(Math.min(x1, x2))}" y="${f(Math.min(y1, y2))}" width="${f(Math.abs(x2 - x1))}" height="${f(Math.abs(y2 - y1))}" ${attrs}/>`;
    }
    if (t === "circle") {
      const [cx, cy] = P(child(node, "center"));
      const [ex, ey] = P(child(node, "end"));
      const r = Math.hypot(ex - cx, ey - cy);
      track([[cx, cy]], r);
      return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" ${attrs}/>`;
    }
    if (t === "arc") {
      const s = P(child(node, "start"));
      const e = P(child(node, "end"));
      const mid = child(node, "mid");
      if (mid) {
        const m = P(mid);
        track([s, m, e]);
        return `<path d="${arcPath(s, m, e).d}" ${attrs.replace(/fill="[^"]*"/, 'fill="none"')}/>`;
      }
      // KiCad 6 之前：start 是圓心、end 是起點、angle 是掃過的角度。
      const angle = num(child(node, "angle")?.[1]);
      const r = Math.hypot(e[0] - s[0], e[1] - s[1]);
      const a0 = Math.atan2(e[1] - s[1], e[0] - s[0]);
      const a1 = a0 + (angle * Math.PI) / 180;
      const end: [number, number] = [s[0] + r * Math.cos(a1), s[1] + r * Math.sin(a1)];
      track([e, end]);
      return `<path d="M${f(e[0])} ${f(e[1])}A${f(r)} ${f(r)} 0 ${Math.abs(angle) > 180 ? 1 : 0} ${angle > 0 ? 1 : 0} ${f(end[0])} ${f(end[1])}" ${attrs.replace(/fill="[^"]*"/, 'fill="none"')}/>`;
    }
    if (t === "poly") {
      const pts = children(child(node, "pts"), "xy").map(P);
      if (pts.length < 2) return "";
      track(pts);
      return `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" ${attrs}/>`;
    }
    if (t === "curve" || t === "bezier") {
      const pts = children(child(node, "pts"), "xy").map(P);
      if (pts.length !== 4) return "";
      track(pts);
      const [a, b, c2, d] = pts as [number, number][];
      return `<path d="M${f(a![0])} ${f(a![1])}C${f(b![0])} ${f(b![1])} ${f(c2![0])} ${f(c2![1])} ${f(d![0])} ${f(d![1])}" ${attrs.replace(/fill="[^"]*"/, 'fill="none"')}/>`;
    }
    return "";
  };

  for (let k = 1; k < fp.length; k++) {
    const node = fp[k] as SList;
    const t = tok(node);
    if (!t) continue;
    if (["fp_line", "fp_rect", "fp_circle", "fp_arc", "fp_poly", "fp_curve"].includes(t)) {
      const key = layerKey(str(child(node, "layer")?.[1]));
      if (key) canvas.add(key, graphic(node, PCB_COLORS[key]!));
    } else if (t === "fp_text" || t === "property") {
      if (hidden(node)) continue;
      const key = layerKey(str(child(node, "layer")?.[1]));
      if (!key) continue;
      let text = str(node[2]);
      if (t === "property" && !child(node, "layer")) continue;
      text = text.replace(/\$\{REFERENCE\}/g, reference).replace(/\$\{VALUE\}/g, value);
      if (!text) continue;
      const at = child(node, "at");
      const [x, y] = P(at);
      const st = textStyle(node);
      canvas.text(key, x, y, text, st.height, upright(num(at?.[3])), st.h, st.v, PCB_COLORS[key]!, fontExtra(st));
    } else if (t === "zone") {
      // 封裝內的禁止區（keepout）：虛線外框加淡色填滿。
      for (const poly of children(node, "polygon")) {
        const pts = children(child(poly, "pts"), "xy").map(P);
        if (pts.length < 3) continue;
        for (const [x, y] of pts) canvas.extend(x, y);
        canvas.add("keepout", `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${PCB_COLORS.keepout}" fill-opacity="0.12" stroke="${PCB_COLORS.keepout}" stroke-width="0.1" stroke-dasharray="0.5 0.3"/>`);
      }
    } else if (t === "pad") pad(node);
  }

  function pad(node: SList) {
    const number = str(node[1]);
    const type = str(node[2]);
    const shape = str(node[3]);
    const at = child(node, "at");
    const [x, y] = P(at);
    const angle = num(at?.[3]);
    const [w, h] = nums(child(node, "size"), 2) as [number, number];
    const layers = (child(node, "layers") ?? []).slice(1).map(str);
    const front = layers.some((l) => l === "F.Cu" || l === "*.Cu" || l === "F&B.Cu");
    const back = layers.some((l) => l === "B.Cu");
    const color = type === "thru_hole" ? PCB_COLORS.pth! : front ? PCB_COLORS["F.Cu"]! : back ? PCB_COLORS["B.Cu"]! : PCB_COLORS["F.Cu"]!;
    const tr = ` transform="translate(${f(x)} ${f(y)})${angle ? ` rotate(${f(-angle)})` : ""}"`;
    const parts: string[] = [];
    const rectShape = (rx: number) => `<rect x="${f(-w / 2)}" y="${f(-h / 2)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${f(rx)}"` : ""} fill="${color}"/>`;
    if (type !== "np_thru_hole") {
      if (shape === "circle") parts.push(`<circle r="${f(w / 2)}" fill="${color}"/>`);
      else if (shape === "oval") parts.push(rectShape(Math.min(w, h) / 2));
      else if (shape === "roundrect") parts.push(rectShape(num(child(node, "roundrect_rratio")?.[1], 0.25) * Math.min(w, h)));
      else if (shape === "trapezoid") {
        const [ddx, ddy] = nums(child(node, "rect_delta"), 2) as [number, number];
        // KiCad：rect_delta 的 x 讓上下邊不等寬，y 讓左右邊不等高。
        const pts = [
          [-w / 2 - ddy / 2, -h / 2 + ddx / 2],
          [w / 2 + ddy / 2, -h / 2 - ddx / 2],
          [w / 2 - ddy / 2, h / 2 + ddx / 2],
          [-w / 2 + ddy / 2, h / 2 - ddx / 2],
        ];
        parts.push(`<polygon points="${pts.map(([a, b]) => `${f(a!)},${f(b!)}`).join(" ")}" fill="${color}"/>`);
      } else if (shape === "custom") {
        const anchor = str(child(child(node, "options"), "anchor")?.[1]);
        if (anchor === "circle") parts.push(`<circle r="${f(w / 2)}" fill="${color}"/>`);
        else parts.push(rectShape(0));
        for (const prim of (child(node, "primitives") ?? []).slice(1) as SList[]) {
          const isPoly = tok(prim) === "gr_poly";
          parts.push(graphic(prim, color, true, isPoly));
          // 自訂形狀可能超出錨點：邊界以點估算。
          for (const xy of children(child(prim, "pts"), "xy")) canvas.extend(x + num(xy[1]), y + num(xy[2]));
        }
      } else parts.push(rectShape(0)); // rect、chamfered rect 以矩形近似
    }
    // 鑽孔
    const drill = child(node, "drill");
    if (drill && (type === "thru_hole" || type === "np_thru_hole")) {
      const oval = drill[1] === "oval";
      const dw = num(drill[oval ? 2 : 1]);
      const dh = oval ? num(drill[3], dw) : dw;
      const off = child(drill, "offset");
      const ox = num(off?.[1]);
      const oy = num(off?.[2]);
      const edge = type === "np_thru_hole" ? ` stroke="${PCB_COLORS.holeEdge}" stroke-width="0.05"` : "";
      if (dw > 0) parts.push(oval && dw !== dh ? `<rect x="${f(ox - dw / 2)}" y="${f(oy - dh / 2)}" width="${f(dw)}" height="${f(dh)}" rx="${f(Math.min(dw, dh) / 2)}" fill="${PCB_COLORS.hole}"${edge}/>` : `<circle cx="${f(ox)}" cy="${f(oy)}" r="${f(dw / 2)}" fill="${PCB_COLORS.hole}"${edge}/>`);
      if (type === "np_thru_hole") canvas.extend(x, y, Math.max(dw, dh) / 2);
    }
    canvas.add("pads", `<g${tr}>${parts.join("")}</g>`);
    // 邊界：旋轉後的外接矩形。
    const r = (angle * Math.PI) / 180;
    const bw = Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r));
    const bh = Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r));
    if (type !== "np_thru_hole") {
      canvas.extend(x - bw / 2, y - bh / 2);
      canvas.extend(x + bw / 2, y + bh / 2);
    }
    // 焊墊編號：沿焊墊長邊、字高依焊墊大小。
    if (number && type !== "np_thru_hole") {
      const vertical = bh > bw * 1.05;
      const long = vertical ? bh : bw;
      const short = vertical ? bw : bh;
      const height = Math.min(short * 0.45, (long * 0.85) / Math.max(1, number.length) / (FONT_SCALE * CHAR_W), 1.5);
      if (height > 0.05) canvas.add("padNumbers", `<text x="${f(x)}" y="${f(y)}" font-size="${f(height * FONT_SCALE)}" text-anchor="middle" dominant-baseline="central" fill="${PCB_COLORS.padNumber}" fill-opacity="0.9"${vertical ? ` transform="rotate(-90 ${f(x)} ${f(y)})"` : ""}>${esc(number)}</text>`);
    }
  }

  return canvas.svg(PCB_ORDER, PCB_COLORS.background!, 1);
}
