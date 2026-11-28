// Markdown → 知識庫頁面（KB-55、ADR 0036）：把 GFM 風格的 Markdown 解析成與編輯器（Tiptap）相同結構的 Yjs 文件。
// 自己寫一個小解析器而不引入 markdown-it／remark：只需要編輯器看得懂的區塊，Pi 上也少一個相依（NFR-6）。
// 支援：標題、段落、粗斜體與刪除線、行內程式碼、連結與圖片、清單（含巢狀與待辦）、引用、程式碼區塊（含 mermaid）、
// 區塊公式（$$）、表格、分隔線、YAML front matter。不支援的語法（HTML 區塊等）保留成純文字，不會遺失內容。
import * as Y from "yjs";

export interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  /** 文字節點專用。 */
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

type Mark = { type: string; attrs?: Record<string, unknown> };

// ---------- 行內 ----------

const SAFE_HREF = /^(https?:\/\/|mailto:|\/|#|\.{1,2}\/)/i;

function safeHref(href: string) {
  const h = href.trim().replace(/^<|>$/g, "");
  const normalized = h.replace(/[\u0000-\u001f\s]+/g, "");
  return SAFE_HREF.test(normalized) || !/^[a-z][a-z0-9+.-]*:/i.test(normalized) ? h : null;
}

function text(t: string, marks: Mark[]): PMNode {
  return marks.length > 0 ? { type: "text", text: t, marks } : { type: "text", text: t };
}

/** 找下一個未被跳脫的 token。 */
function indexOfToken(src: string, token: string, from: number) {
  for (let i = from; i < src.length; i++) {
    if (src[i] === "\\") {
      i++;
      continue;
    }
    if (src.startsWith(token, i)) return i;
  }
  return -1;
}

export function parseInline(src: string, marks: Mark[] = []): PMNode[] {
  const out: PMNode[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push(text(buf, marks));
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\" && i + 1 < src.length) {
      const next = src[i + 1]!;
      if (next === "\n") {
        flush();
        out.push({ type: "hardBreak" });
        i += 2;
        continue;
      }
      if (/[\\`*_{}[\]()#+\-.!|~<>$=]/.test(next)) {
        buf += next;
        i += 2;
        continue;
      }
    }
    if (ch === "`") {
      let n = 1;
      while (src[i + n] === "`") n++;
      const fence = "`".repeat(n);
      const end = src.indexOf(fence, i + n);
      if (end > i + n) {
        flush();
        out.push(text(src.slice(i + n, end).replace(/^ (.*) $/s, "$1"), [...marks, { type: "code" }]));
        i = end + n;
        continue;
      }
    }
    if (ch === "!" && src[i + 1] === "[") {
      const m = /^!\[([^\]]*)\]\(\s*(<[^>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(src.slice(i));
      if (m) {
        flush();
        // 編輯器的圖片是區塊；行內圖片退成「替代文字」連結，不遺失圖片位置。
        const href = safeHref(m[2]!);
        const label = m[1] || m[2]!;
        out.push(text(label, href ? [...marks, { type: "link", attrs: { href } }] : marks));
        i += m[0].length;
        continue;
      }
    }
    if (ch === "[") {
      const m = /^\[((?:[^[\]\\]|\\.|\[[^\]]*\])*)\]\(\s*(<[^>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(src.slice(i));
      if (m) {
        flush();
        const href = safeHref(m[2]!);
        out.push(...parseInline(m[1]!, href ? [...marks, { type: "link", attrs: { href } }] : marks));
        i += m[0].length;
        continue;
      }
    }
    if (ch === "<") {
      const auto = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/i.exec(src.slice(i));
      if (auto) {
        flush();
        out.push(text(auto[1]!, [...marks, { type: "link", attrs: { href: auto[1]! } }]));
        i += auto[0].length;
        continue;
      }
      const br = /^<br\s*\/?>/i.exec(src.slice(i));
      if (br) {
        flush();
        out.push({ type: "hardBreak" });
        i += br[0].length;
        continue;
      }
    }
    // 強調：** __ ~~ 與單一的 * _（底線需在字邊界，避免 snake_case 被吃掉）。
    let matchedEmphasis = false;
    for (const [token, mark] of [["**", "bold"], ["__", "bold"], ["~~", "strike"]] as const) {
      if (src.startsWith(token, i) && !/\s/.test(src[i + token.length] ?? " ")) {
        const end = indexOfToken(src, token, i + token.length);
        if (end > i + token.length && !/\s/.test(src[end - 1]!)) {
          if (token === "__" && /\w/.test(src[i - 1] ?? " ")) break;
          flush();
          out.push(...parseInline(src.slice(i + token.length, end), [...marks, { type: mark }]));
          i = end + token.length;
          matchedEmphasis = true;
          break;
        }
      }
    }
    if (matchedEmphasis) continue;
    if ((ch === "*" || ch === "_") && !/\s/.test(src[i + 1] ?? " ") && src[i + 1] !== ch) {
      if (!(ch === "_" && /\w/.test(src[i - 1] ?? " "))) {
        let end = -1;
        for (let j = i + 1; j < src.length; j++) {
          if (src[j] === "\\") {
            j++;
            continue;
          }
          if (src[j] === ch && src[j + 1] !== ch && !/\s/.test(src[j - 1]!) && !(ch === "_" && /\w/.test(src[j + 1] ?? " "))) {
            end = j;
            break;
          }
        }
        if (end > i + 1) {
          flush();
          out.push(...parseInline(src.slice(i + 1, end), [...marks, { type: "italic" }]));
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === "\n") {
      if (/ {2,}$/.test(buf)) {
        buf = buf.replace(/ +$/, "");
        flush();
        out.push({ type: "hardBreak" });
      } else {
        buf += " ";
      }
      i++;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

/** 強調處理完後，剩下的字串繼續以同一組 marks 解析並接在後面。 */
function finish(out: PMNode[], buf: string, marks: Mark[], rest: string): PMNode[] {
  if (buf) out.push(text(buf, marks));
  return [...out, ...parseInline(rest, marks)];
}

/** 合併相鄰且標記相同的文字節點，並去掉空節點。 */
function normalize(nodes: PMNode[]): PMNode[] {
  const out: PMNode[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (n.type === "text" && !n.text) continue;
    if (prev && prev.type === "text" && n.type === "text" && JSON.stringify(prev.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      prev.text = (prev.text ?? "") + (n.text ?? "");
    } else out.push({ ...n });
  }
  return out;
}

const para = (src: string): PMNode => {
  const content = normalize(parseInline(src.trim()));
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
};

// ---------- 區塊 ----------

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const TABLE_DELIM = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(\s*(<[^>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)\s*$/;

const indentOf = (line: string) => /^ */.exec(line.replace(/\t/g, "    "))![0].length;
const isBlank = (line: string) => line.trim() === "";

function startsBlock(line: string, next?: string) {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line) ||
    /^\s*\$\$/.test(line) ||
    (line.includes("|") && next !== undefined && TABLE_DELIM.test(next) && next.includes("-"))
  );
}

function splitRow(line: string) {
  const cells: string[] = [];
  let cur = "";
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (t[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
}

export function parseBlocks(lines: string[]): PMNode[] {
  const out: PMNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1]!;
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}\\s*$`).test(lines[i]!)) body.push(lines[i++]!);
      i++;
      const lang = fence[2]!.toLowerCase();
      // 與編輯器的匯出對稱：```math 與 ```latex 是區塊公式。
      if (lang === "math" || lang === "latex") out.push({ type: "mathBlock", attrs: { latex: body.join("\n") } });
      else out.push({ type: "codeBlock", attrs: lang ? { language: lang } : {}, content: body.length > 0 ? [{ type: "text", text: body.join("\n") }] : undefined });
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      const first = line.trim().slice(2);
      const body: string[] = [];
      const closeSame = first.endsWith("$$") && first.length > 2;
      if (closeSame) body.push(first.slice(0, -2));
      else {
        if (first) body.push(first);
        i++;
        while (i < lines.length && !lines[i]!.includes("$$")) body.push(lines[i++]!);
        const last = lines[i]?.trim() ?? "";
        if (last.length > 2) body.push(last.replace(/\$\$\s*$/, ""));
      }
      i++;
      out.push({ type: "mathBlock", attrs: { latex: body.join("\n").trim() } });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const content = normalize(parseInline(heading[2]!));
      out.push({ type: "heading", attrs: { level: heading[1]!.length }, ...(content.length > 0 ? { content } : {}) });
      i++;
      continue;
    }
    if (HR.test(line)) {
      out.push({ type: "horizontalRule" });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && (QUOTE.test(lines[i]!) || (!isBlank(lines[i]!) && inner.length > 0 && !startsBlock(lines[i]!)))) {
        inner.push(lines[i]!.replace(/^ {0,3}> ?/, ""));
        i++;
      }
      const content = parseBlocks(inner);
      out.push({ type: "blockquote", content: content.length > 0 ? content : [{ type: "paragraph" }] });
      continue;
    }
    if (ITEM.test(line)) {
      const [node, next] = parseList(lines, i);
      out.push(node);
      i = next;
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_DELIM.test(lines[i + 1]!) && lines[i + 1]!.includes("-")) {
      const rows: string[][] = [splitRow(line)];
      i += 2;
      while (i < lines.length && !isBlank(lines[i]!) && lines[i]!.includes("|")) rows.push(splitRow(lines[i++]!));
      const width = Math.max(...rows.map((r) => r.length));
      out.push({
        type: "table",
        content: rows.map((r, ri) => ({
          type: "tableRow",
          content: Array.from({ length: width }, (_, ci) => ({ type: ri === 0 ? "tableHeader" : "tableCell", content: [para(r[ci] ?? "")] })),
        })),
      });
      continue;
    }
    const image = IMAGE_LINE.exec(line);
    if (image && safeHref(image[2]!)) {
      out.push({ type: "image", attrs: { src: safeHref(image[2]!), alt: image[1] ?? "" } });
      i++;
      continue;
    }
    // 段落：連續的非空行，直到遇到另一種區塊。
    const body: string[] = [line];
    i++;
    while (i < lines.length && !isBlank(lines[i]!) && !startsBlock(lines[i]!, lines[i + 1])) {
      // Setext 標題：段落下一行是 === 或 ---。
      if (/^ {0,3}=+\s*$/.test(lines[i]!) || /^ {0,3}-+\s*$/.test(lines[i]!)) break;
      body.push(lines[i++]!);
    }
    const underline = lines[i];
    if (underline !== undefined && (/^ {0,3}=+\s*$/.test(underline) || /^ {0,3}-+\s*$/.test(underline))) {
      i++;
      const content = normalize(parseInline(body.join("\n").trim()));
      out.push({ type: "heading", attrs: { level: underline.trim().startsWith("=") ? 1 : 2 }, ...(content.length > 0 ? { content } : {}) });
    } else out.push(para(body.join("\n")));
  }
  return out;
}

function parseList(lines: string[], start: number): [PMNode, number] {
  const first = ITEM.exec(lines[start]!)!;
  const baseIndent = indentOf(first[1]!);
  const ordered = /\d/.test(first[2]!);
  const items: { checked: boolean | null; blocks: PMNode[] }[] = [];
  let i = start;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]!);
    if (!m || indentOf(m[1]!) > baseIndent + 1 || indentOf(m[1]!) < baseIndent || /\d/.test(m[2]!) !== ordered) break;
    const marker = m[1]!.length + m[2]!.length + Math.max(1, m[3]!.length);
    let head = m[4]!;
    let checked: boolean | null = null;
    const task = /^\[([ xX])\]\s+(.*)$/.exec(head);
    // 待辦項目與一般項目不能在同一個清單：種類一換就另起一個清單。
    if (items.length > 0 && Boolean(task) !== (items[0]!.checked !== null)) break;
    if (task) {
      checked = task[1] !== " ";
      head = task[2]!;
    }
    const body: string[] = [head];
    i++;
    while (i < lines.length) {
      const l = lines[i]!;
      if (isBlank(l)) {
        // 空行之後仍是縮排的內容，才屬於這個項目。
        let j = i + 1;
        while (j < lines.length && isBlank(lines[j]!)) j++;
        if (j < lines.length && indentOf(lines[j]!) >= marker) {
          body.push("");
          i++;
          continue;
        }
        break;
      }
      if (indentOf(l) >= marker) {
        body.push(l.replace(/\t/g, "    ").slice(Math.min(marker, indentOf(l))));
        i++;
        continue;
      }
      // 沒縮排但不是新區塊：延續上一段（lazy continuation）。
      if (!ITEM.test(l) && !startsBlock(l) && !isBlank(body[body.length - 1]!)) {
        body.push(l.trim());
        i++;
        continue;
      }
      break;
    }
    let blocks = parseBlocks(body);
    if (blocks[0]?.type !== "paragraph") blocks = [{ type: "paragraph" }, ...blocks];
    items.push({ checked, blocks });
    // 清單之間的空行不會中斷清單。
    let j = i;
    while (j < lines.length && isBlank(lines[j]!)) j++;
    const nextItem = j < lines.length ? ITEM.exec(lines[j]!) : null;
    if (nextItem && indentOf(nextItem[1]!) === baseIndent && /\d/.test(nextItem[2]!) === ordered) i = j;
  }
  const isTask = items.length > 0 && items[0]!.checked !== null;
  if (isTask) {
    return [{ type: "taskList", content: items.map((it) => ({ type: "taskItem", attrs: { checked: Boolean(it.checked) }, content: it.blocks })) }, i];
  }
  const startNum = ordered ? Number(/\d+/.exec(first[2]!)![0]) : undefined;
  return [
    {
      type: ordered ? "orderedList" : "bulletList",
      ...(ordered ? { attrs: { start: startNum } } : {}),
      content: items.map((it) => ({ type: "listItem", content: it.blocks })),
    },
    i,
  ];
}

// ---------- 整份文件 ----------

export interface ParsedMarkdown {
  title: string;
  blocks: PMNode[];
}

/** 去掉 YAML front matter（--- 包起來的開頭）；有 title 欄位就拿來當標題。 */
function stripFrontMatter(src: string): { body: string; title: string | null } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { body: src.replace(/^﻿/, ""), title: null };
  const title = /^title:\s*["']?(.*?)["']?\s*$/m.exec(m[1]!)?.[1] ?? null;
  return { body: src.slice(m[0].length), title: title || null };
}

/** 解析一份 Markdown。標題：front matter 的 title → 第一個 H1（並從內文移除，除非 extractTitle=false）→ 檔名。 */
export function parseMarkdown(src: string, fallbackTitle = "", options: { extractTitle?: boolean } = {}): ParsedMarkdown {
  const { extractTitle = true } = options;
  const { body, title: fmTitle } = stripFrontMatter(src);
  const blocks = parseBlocks(body.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"));
  let title = fmTitle ?? "";
  if (extractTitle) {
    const h1 = blocks[0];
    if (h1?.type === "heading" && h1.attrs?.level === 1) {
      const plain = (h1.content ?? []).map((n) => n.text ?? "").join("");
      if (!title) title = plain;
      if (plain === title) blocks.shift();
    }
  }
  return { title: (title || fallbackTitle).trim().slice(0, 200), blocks };
}

/** 檔名去掉資料夾與副檔名，當作沒有標題時的頁面名稱。 */
export function titleFromPath(path: string) {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.(md|markdown)$/i, "").replace(/[-_]+/g, " ").trim();
}

// ---------- ProseMirror JSON → Yjs（與 y-prosemirror 相同的表示法） ----------

function toYNode(node: PMNode): Y.XmlElement {
  const el = new Y.XmlElement(node.type);
  for (const [k, v] of Object.entries(node.attrs ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, v as string);
  const children: (Y.XmlElement | Y.XmlText)[] = [];
  let run: PMNode[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const t = new Y.XmlText();
    // 標記以屬性存在文字的 delta 上：{ bold: {}, link: { href } }。
    t.applyDelta(
      run.map((r) => {
        const attributes: Record<string, unknown> = {};
        for (const m of r.marks ?? []) attributes[m.type] = m.attrs ?? {};
        return Object.keys(attributes).length > 0 ? { insert: r.text ?? "", attributes } : { insert: r.text ?? "" };
      }),
    );
    children.push(t);
    run = [];
  };
  for (const c of node.content ?? []) {
    if (c.type === "text") run.push(c);
    else {
      flush();
      children.push(toYNode(c));
    }
  }
  flush();
  if (children.length > 0) el.insert(0, children);
  return el;
}

/** 把區塊寫進 Yjs 文件（Tiptap 的 Collaboration 預設使用 "default" 這個 fragment）。 */
export function blocksToYDoc(blocks: PMNode[], doc: Y.Doc = new Y.Doc()): Y.Doc {
  const fragment = doc.getXmlFragment("default");
  doc.transact(() => {
    if (fragment.length > 0) fragment.delete(0, fragment.length);
    fragment.insert(0, blocks.map(toYNode));
  });
  return doc;
}
