// 知識庫頁面匯出成 Markdown（KB-42）與 AI 讀取頁面（read_kb_page）：把編輯器內容（ProseMirror JSON）轉成 GFM 風格的 Markdown。
// 純函式、沒有 import：前端（apps/web/src/pages/kb/exportMarkdown.ts）直接引用這個檔案，不要加入 Node 專用的相依。
// 沒有對應語法的區塊用最接近的寫法：標註→引用、收合清單→<details>、公式→$$、Mermaid→```mermaid、嵌入的資料庫與目錄→以說明文字代替。

export interface PMNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

export interface ExportOptions {
  /** 頁面提及的顯示名稱；查不到時用「頁面」。 */
  pageTitle?: (pageId: string) => string | undefined;
  /** 頁面連結的網址。 */
  pageHref?: (pageId: string) => string;
  /** 文字的 fallback，例如資料庫嵌入的說明。 */
  labels?: { database: string; toc: string; page: string; task: string; syncedBlock?: string };
}

const defaults: Required<ExportOptions> = {
  pageTitle: () => undefined,
  pageHref: (id) => `/kb/${id}`,
  labels: { database: "資料庫檢視", toc: "目錄", page: "頁面", task: "任務", syncedBlock: "同步區塊" },
};

function escapeText(text: string) {
  // 只跳脫會改變行內格式的字元；行首的 # - > 由區塊層處理。
  return text.replace(/([\\`*_~[\]<>|])/g, "\\$1");
}

function wrapMarks(text: string, marks: PMNode["marks"] = []): string {
  if (!text) return "";
  let out = marks.some((m) => m.type === "code") ? `\`${text.replace(/`/g, "\\`")}\`` : escapeText(text);
  // 前後的空白放到標記外，否則 **粗 ** 在 Markdown 裡不成立。
  const lead = /^\s*/.exec(out)![0];
  const trail = /\s*$/.exec(out)![0];
  const core = out.trim();
  if (!core) return out;
  out = core;
  for (const m of marks) {
    switch (m.type) {
      case "bold":
        out = `**${out}**`;
        break;
      case "italic":
        out = `*${out}*`;
        break;
      case "strike":
        out = `~~${out}~~`;
        break;
      case "underline":
        out = `<u>${out}</u>`;
        break;
      case "highlight":
        out = `==${out}==`;
        break;
      case "link": {
        const href = String(m.attrs?.href ?? "");
        out = href ? `[${out}](${href.replace(/\)/g, "%29")})` : out;
        break;
      }
    }
  }
  return lead + out + trail;
}

function inline(nodes: PMNode[] = [], o: Required<ExportOptions>): string {
  return nodes
    .map((n) => {
      switch (n.type) {
        case "text":
          return wrapMarks(n.text ?? "", n.marks);
        case "hardBreak":
          return "  \n";
        case "mathInline":
          return `$${String(n.attrs?.latex ?? "")}$`;
        case "image":
          return `![${String(n.attrs?.alt ?? "")}](${String(n.attrs?.src ?? "")})`;
        case "taskChip":
          return `[${o.labels.task}](/projects?item=${String(n.attrs?.workItemId ?? "")})`;
        case "pageMention": {
          const id = String(n.attrs?.pageId ?? "");
          return `[${escapeText(o.pageTitle(id) ?? o.labels.page)}](${o.pageHref(id)})`;
        }
        default:
          return inline(n.content, o);
      }
    })
    .join("");
}

function indent(text: string, prefix: string, first = prefix) {
  return text
    .split("\n")
    .map((l, i) => (l === "" ? "" : (i === 0 ? first : prefix) + l))
    .join("\n");
}

function list(node: PMNode, o: Required<ExportOptions>, depth: number): string {
  const ordered = node.type === "orderedList";
  const start = Number(node.attrs?.start ?? 1);
  return (node.content ?? [])
    .map((item, i) => {
      const bullet = node.type === "taskList" ? `- [${item.attrs?.checked ? "x" : " "}] ` : ordered ? `${start + i}. ` : "- ";
      const blocks = (item.content ?? []).map((b) => block(b, o, depth + 1)).filter(Boolean);
      const [head = "", ...rest] = blocks;
      const pad = " ".repeat(bullet.length);
      return indent([head, ...rest].join("\n"), pad, bullet);
    })
    .join("\n");
}

function table(node: PMNode, o: Required<ExportOptions>): string {
  const rows = (node.content ?? []).map((row) => (row.content ?? []).map((cell) => (cell.content ?? []).map((b) => inline(b.content, o)).join(" ").replace(/(?<!\\)\|/g, "\\|").replace(/\n/g, " ")));
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
  const [head = [], ...body] = rows;
  return [`| ${pad(head).join(" | ")} |`, `| ${Array(width).fill("---").join(" | ")} |`, ...body.map((r) => `| ${pad(r).join(" | ")} |`)].join("\n");
}

function block(node: PMNode, o: Required<ExportOptions>, depth = 0): string {
  const kids = (list_: PMNode[] = []) => list_.map((b) => block(b, o, depth)).filter((s) => s !== "").join("\n\n");
  switch (node.type) {
    case "paragraph":
      return inline(node.content, o);
    case "heading":
      return `${"#".repeat(Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1))))} ${inline(node.content, o)}`;
    case "bulletList":
    case "orderedList":
    case "taskList":
      return list(node, o, depth);
    case "blockquote":
      return indent(kids(node.content), "> ");
    case "callout":
      return indent(`${String(node.attrs?.icon ?? "💡")} ${kids(node.content)}`.replace(/\n\n/g, "\n\n"), "> ");
    case "codeBlock": {
      const lang = String(node.attrs?.language ?? "");
      const code = (node.content ?? []).map((n) => n.text ?? "").join("");
      const fence = code.includes("```") ? "~~~~" : "```";
      return `${fence}${lang}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table":
      return table(node, o);
    case "image":
      return `![${String(node.attrs?.alt ?? "")}](${String(node.attrs?.src ?? "")})`;
    case "mathBlock":
      return `$$\n${String(node.attrs?.latex ?? "")}\n$$`;
    case "details": {
      const [summary, ...rest] = node.content ?? [];
      return `<details>\n<summary>${inline(summary?.content, o)}</summary>\n\n${kids(rest.flatMap((c) => c.content ?? []))}\n\n</details>`;
    }
    case "tableOfContents":
      return `> ${o.labels.toc}`;
    case "fileBlock":
      return `[${escapeText(String(node.attrs?.name ?? ""))}](/api/kb/attachments/${String(node.attrs?.id ?? "")})`;
    case "bookmark":
    case "embed": {
      const url = String(node.attrs?.url ?? "");
      return url ? `<${url}>` : "";
    }
    case "syncedBlock":
      return `> ${o.labels.syncedBlock ?? "同步區塊"}`;
    case "databaseView":
      return `> ${o.labels.database}`;
    case "projectTasksView":
      return `> ${o.labels.task}`;
    case "pageMention":
      return inline([node], o);
    default:
      return node.content ? kids(node.content) : "";
  }
}

export function toMarkdown(doc: PMNode, title = "", options: ExportOptions = {}): string {
  const o = { ...defaults, ...options, labels: { ...defaults.labels, ...options.labels } };
  const body = (doc.content ?? []).map((b) => block(b, o)).filter((s) => s !== "").join("\n\n");
  return `${title ? `# ${escapeText(title)}\n\n` : ""}${body}\n`;
}

/** 檔名：去掉不能用的字元，留下中文與常用符號。 */
export function exportFileName(title: string) {
  const base = title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 80);
  return `${base || "untitled"}.md`;
}
