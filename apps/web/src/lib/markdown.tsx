// 輕量、安全的 Markdown 預覽（TSK-5）：直接產生 React 元素，不用 innerHTML，所以沒有 XSS 的路徑；
// 原始 HTML 一律當文字顯示。連結只允許 http(s)、mailto 與站內路徑；圖片只允許 http(s) 與站內 /api/。
// 支援：標題、段落（換行保留）、粗體、斜體、刪除線、行內程式碼、程式碼區塊、引用、分隔線、項目與編號清單（可巢狀）、待辦清單、連結、圖片、@提及。
// 不支援表格與腳註（GitHub Issue 的內文仍以文字顯示，完整渲染在 GitHub）。
import { Checkbox } from "@/components/ui/checkbox";
import type { ReactNode } from "react";

export function safeHref(url: string): string | null {
  const u = url.trim();
  if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) return u;
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  if (u.startsWith("#")) return u;
  return null;
}

export function safeImageSrc(url: string): string | null {
  const u = url.trim();
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith("/api/")) return u;
  return null;
}

// 群組：1 反引號 2 程式碼 3 圖片說明 4 圖片網址 5 連結文字 6 連結網址 7 ** 8 __ 9 ~~ 10 * 11 _ 12 網址 13 提及前綴 14 提及名稱
const INLINE =
  /(`+)([\s\S]*?[^`])\1(?!`)|!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|(^|[^\w@.])@([A-Za-z0-9][A-Za-z0-9._-]{0,38})/g;

export function renderInline(text: string, keyPrefix = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    const key = `${keyPrefix}${n++}`;
    if (at > last) out.push(text.slice(last, at));
    if (m[14] !== undefined && m[13]) out.push(m[13]);
    if (m[2] !== undefined) {
      out.push(
        <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-inline-code">
          {m[2]}
        </code>,
      );
    } else if (m[4] !== undefined) {
      const src = safeImageSrc(m[4]);
      out.push(src ? <img key={key} src={src} alt={m[3] ?? ""} loading="lazy" className="my-1 max-h-96 max-w-full rounded-md border border-border" /> : m[0]);
    } else if (m[6] !== undefined) {
      const href = safeHref(m[6]);
      out.push(
        href ? (
          <a key={key} href={href} target={href.startsWith("/") || href.startsWith("#") ? undefined : "_blank"} rel="noreferrer noopener" className="text-primary underline underline-offset-2">
            {renderInline(m[5]!, `${key}-`)}
          </a>
        ) : (
          m[0]
        ),
      );
    } else if (m[7] !== undefined || m[8] !== undefined) {
      out.push(<strong key={key}>{renderInline((m[7] ?? m[8])!, `${key}-`)}</strong>);
    } else if (m[9] !== undefined) {
      out.push(<del key={key}>{renderInline(m[9], `${key}-`)}</del>);
    } else if (m[10] !== undefined || m[11] !== undefined) {
      out.push(<em key={key}>{renderInline((m[10] ?? m[11])!, `${key}-`)}</em>);
    } else if (m[12] !== undefined) {
      out.push(
        <a key={key} href={m[12]} target="_blank" rel="noreferrer noopener" className="break-all text-primary underline underline-offset-2">
          {m[12]}
        </a>,
      );
    } else if (m[14] !== undefined) {
      out.push(
        <span key={key} className="rounded bg-accent px-1 text-foreground">
          @{m[14]}
        </span>,
      );
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

interface ListItem {
  ordered: boolean;
  task: boolean | null;
  text: string;
  children: ListItem[];
}

const LIST_LINE = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;

function parseList(lines: string[], start: number): { items: ListItem[]; ordered: boolean; next: number } {
  const stack: { indent: number; items: ListItem[] }[] = [];
  let top: ListItem[] = [];
  let ordered = false;
  let i = start;
  for (; i < lines.length; i++) {
    const m = LIST_LINE.exec(lines[i]!);
    if (!m) break;
    const indent = m[1]!.replace(/\t/g, "  ").length;
    const isOrdered = /\d/.test(m[2]!);
    const item: ListItem = { ordered: isOrdered, task: m[3] === undefined ? null : m[3] !== " ", text: m[4]!, children: [] };
    if (stack.length === 0) {
      stack.push({ indent, items: top });
      ordered = isOrdered;
    } else {
      const cur = stack[stack.length - 1]!;
      if (indent > cur.indent) {
        const parent = cur.items[cur.items.length - 1];
        if (parent) stack.push({ indent, items: parent.children });
      } else {
        while (stack.length > 1 && stack[stack.length - 1]!.indent > indent) stack.pop();
      }
    }
    stack[stack.length - 1]!.items.push(item);
  }
  return { items: top, ordered, next: i };
}

function renderList(items: ListItem[], ordered: boolean, key: string): ReactNode {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag key={key} className={`my-1 flex flex-col gap-0.5 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>
      {items.map((it, i) => (
        <li key={i} className={it.task !== null ? "-ml-5 flex list-none flex-wrap items-start gap-2" : undefined}>
          {it.task !== null && <Checkbox checked={it.task} aria-readonly="true" disabled aria-label={it.text} className="pointer-events-none mt-1" />}
          <span className={it.task ? "text-muted-foreground line-through" : undefined}>{renderInline(it.text, `${key}-${i}-`)}</span>
          {it.children.length > 0 && <div className="w-full">{renderList(it.children, it.children[0]!.ordered, `${key}-${i}c`)}</div>}
        </li>
      ))}
    </Tag>
  );
}

export function renderMarkdown(src: string): ReactNode[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const key = `b${k++}`;
    if (line.trim() === "") {
      i++;
      continue;
    }
    const fence = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const body: string[] = [];
      const ch = fence[1]![0]!;
      const size = fence[1]!.length;
      i++;
      while (i < lines.length && !(lines[i]!.trim().length >= size && [...lines[i]!.trim()].every((c) => c === ch))) body.push(lines[i++]!);
      i++;
      out.push(
        <pre key={key} className="my-2 overflow-x-auto rounded-md border border-border bg-muted p-3 font-mono text-xs">
          <code>{body.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const h = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const cls = ["text-xl font-semibold", "text-lg font-semibold", "text-base font-semibold", "text-sm font-semibold", "text-sm font-medium", "text-sm font-medium text-muted-foreground"][level - 1]!;
      const Tag = `h${level}` as "h1";
      out.push(
        <Tag key={key} className={`mb-1 mt-3 ${cls}`}>
          {renderInline(h[2]!, `${key}-`)}
        </Tag>,
      );
      i++;
      continue;
    }
    if (HR.test(line)) {
      out.push(<hr key={key} className="my-3 border-border" />);
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      out.push(
        <blockquote key={key} className="my-2 border-l-2 border-border pl-3 text-muted-foreground">
          {renderMarkdown(body.join("\n"))}
        </blockquote>,
      );
      continue;
    }
    if (LIST_LINE.test(line)) {
      const { items, ordered, next } = parseList(lines, i);
      out.push(renderList(items, ordered, key));
      i = next;
      continue;
    }
    const para: string[] = [];
    do {
      para.push(lines[i++]!);
    } while (i < lines.length && lines[i]!.trim() !== "" && !/^\s*(#{1,6}\s|>|`{3}|~{3})/.test(lines[i]!) && !LIST_LINE.test(lines[i]!) && !HR.test(lines[i]!));
    out.push(
      <p key={key} className="my-1 break-words">
        {para.map((l, j) => (
          <span key={j}>
            {j > 0 && <br />}
            {renderInline(l, `${key}-${j}-`)}
          </span>
        ))}
      </p>,
    );
  }
  return out;
}
