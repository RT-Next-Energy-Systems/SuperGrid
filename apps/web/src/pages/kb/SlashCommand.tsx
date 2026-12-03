// 「/」快捷指令（對齊 Notion）：輸入 / 開啟，依輸入即時篩選（名稱與別名，例如 h1、todo、ul），
// 上下鍵選取、Enter 執行、Esc 關閉。項目的分組、順序與名稱沿用 Notion 繁體中文版。
import { type Editor, Extension, type Range } from "@tiptap/core";
import { SuggestionOption, SuggestionPanel } from "../../components/app/SuggestionPanel";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { G } from "../../components/app/glyphs";
import { type ComponentType, useEffect, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { t } from "../../i18n";
import { placeFloating } from "../../lib/viewport";
import type { ViewType } from "./database/types";
import { TEXT_COLORS, insertColumns, insertToggleHeading, setBlockColor, withoutBlockIds } from "./layout";

export interface SlashContext {
  /** 目前頁面是否可以新增子頁面（資料庫的列不行）。 */
  canCreatePage: boolean;
  /** 開啟圖片選擇器。 */
  pickImage(): void;
  /** 開啟檔案選擇器（一般檔案附件，KB-50）。 */
  pickFile(): void;
  /** 開啟「連結資料庫檢視」的選單。 */
  openDatabasePicker(): void;
  /** 開啟「嵌入專案任務視圖」的選單。 */
  openProjectTasksPicker(): void;
  /** 開啟「任務晶片」的搜尋選單（TSK-8）。 */
  openTaskPicker(): void;
  /** 在這一頁建立新的同步區塊（KB-52）並插入。 */
  createSyncedBlock(): void;
  /** 插入既有的同步區塊。 */
  openSyncedPicker(): void;
  /** 新增子頁面並回傳 id。 */
  createSubpage(): Promise<string | null>;
  /** 在目前頁面底下建立一個新的行內資料庫，並指定檢視類型。 */
  createInlineDatabase(type: ViewType): Promise<{ databaseId: string; viewId: string | null } | null>;
}

interface SlashItem {
  id: string;
  group: string;
  title: string;
  description: string;
  /** 比對用的別名（小寫）。 */
  keywords: string[];
  icon: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  enabled?: (ctx: SlashContext) => boolean;
  /** 右側顯示的 Markdown 快捷鍵（Notion 的 #、##、[]…），只列 SuperGrid 真的支援的。 */
  hint?: string;
  /** 只在有輸入搜尋字時出現（Notion 的動作與顏色：/delete、/red）。 */
  searchOnly?: boolean;
  run: (editor: Editor, ctx: SlashContext) => void | Promise<void>;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
};

const inlineDb = (type: ViewType, id: string, title: string, description: string, icon: SlashItem["icon"], keywords: string[]): SlashItem => ({
  id,
  group: "database",
  title,
  description,
  keywords: [...keywords, "database", "資料庫", "view", "檢視"],
  icon,
  enabled: (ctx) => ctx.canCreatePage,
  async run(editor, ctx) {
    const made = await ctx.createInlineDatabase(type);
    if (made) editor.chain().focus().insertContent({ type: "databaseView", attrs: { databaseId: made.databaseId, viewId: made.viewId } }).run();
  },
});

/** 游標所在的區塊（清單裡是整個項目），給「/」的動作與顏色用。 */
function currentBlock(e: Editor) {
  const $f = e.state.selection.$from;
  let d = $f.depth;
  if (d > 1 && /item$/i.test($f.node(d - 1).type.name)) d--;
  return { pos: $f.before(d), node: $f.node(d) };
}

const COLOR_ITEMS: SlashItem[] = TEXT_COLORS.flatMap((c): SlashItem[] => [
  { id: `color-${c}`, group: "color", searchOnly: true, title: t(`kb.color.${c}`), description: t("kb.color.text"), keywords: [c, `${c} text`, "color", "顏色"], icon: G.palette, run: (e) => setBlockColor(e, currentBlock(e).pos, "textColor", c) },
  { id: `bg-${c}`, group: "color", searchOnly: true, title: `${t(`kb.color.${c}`)}背景`, description: t("kb.color.background"), keywords: [`${c} background`, `${c} bg`, "background", "背景"], icon: G.palette, run: (e) => setBlockColor(e, currentBlock(e).pos, "bgColor", c) },
]);

// 順序與分組對照 Notion 的「/」選單。
export const SLASH_ITEMS: SlashItem[] = [
  { id: "text", group: "basic", title: "文字", description: "用純文字開始書寫。", keywords: ["text", "paragraph", "p", "段落", "plain"], icon: G.text, run: (e) => void e.chain().focus().clearNodes().setParagraph().run() },
  {
    id: "page", group: "basic", title: "頁面", description: "在這頁底下新增子頁面。", keywords: ["page", "subpage", "子頁面", "新頁面"], icon: G.page,
    enabled: (c) => c.canCreatePage,
    async run(e, c) {
      const id = await c.createSubpage();
      if (id) e.chain().focus().insertContent([{ type: "pageMention", attrs: { pageId: id } }, { type: "text", text: " " }]).run();
    },
  },
  { id: "todo", hint: "[]", group: "basic", title: "待辦事項清單", description: "用待辦事項清單追蹤工作。", keywords: ["todo", "to-do", "task", "list", "checkbox", "check", "[]", "待辦", "核取"], icon: G.task, run: (e) => void e.chain().focus().toggleTaskList().run() },
  { id: "h1", hint: "#", group: "basic", title: "標題 1", description: "大型章節標題。", keywords: ["1", "h1", "heading1", "heading 1", "#", "title", "big", "large", "標題"], icon: G.h1, run: (e) => void e.chain().focus().setHeading({ level: 1 }).run() },
  { id: "h2", hint: "##", group: "basic", title: "標題 2", description: "中型章節標題。", keywords: ["2", "h2", "heading2", "heading 2", "##", "subtitle", "medium", "標題"], icon: G.h2, run: (e) => void e.chain().focus().setHeading({ level: 2 }).run() },
  { id: "h3", hint: "###", group: "basic", title: "標題 3", description: "小型章節標題。", keywords: ["3", "h3", "heading3", "heading 3", "###", "subtitle", "small", "標題"], icon: G.h3, run: (e) => void e.chain().focus().setHeading({ level: 3 }).run() },
  { id: "h4", hint: "####", group: "basic", title: "標題 4", description: "最小的章節標題。", keywords: ["4", "h4", "heading4", "heading 4", "####", "標題"], icon: G.h4, run: (e) => void e.chain().focus().setHeading({ level: 4 }).run() },
  { id: "table", group: "basic", title: "表格", description: "新增簡單的表格。", keywords: ["table", "rows", "columns", "grid", "表格", "欄", "列"], icon: G.tableBlock, run: (e) => void e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "bullet", hint: "-", group: "basic", title: "項目符號清單", description: "建立簡單的項目符號清單。", keywords: ["bullet", "bulleted", "list", "ul", "unordered", "point", "-", "項目", "清單"], icon: G.bulletList, run: (e) => void e.chain().focus().toggleBulletList().run() },
  { id: "number", hint: "1.", group: "basic", title: "編號清單", description: "建立附編號的清單。", keywords: ["number", "numbered", "ordered", "ol", "list", "1.", "編號", "清單"], icon: G.orderedList, run: (e) => void e.chain().focus().toggleOrderedList().run() },
  { id: "toggle", hint: ">", group: "basic", title: "收合清單", description: "可展開與收合的內容。", keywords: ["toggle", "collapsible", "expand", "details", "收合", "摺疊", "展開"], icon: G.chevronRight, run: (e) => void e.chain().focus().setDetails().updateAttributes("details", { open: true }).run() },
  { id: "toggle-h1", group: "basic", title: "收合標題 1", description: "可收合的大型標題。", keywords: ["toggle heading 1", "toggle h1", "collapsible heading", "收合標題", "摺疊標題", "1"], icon: G.h1, run: (e) => insertToggleHeading(e, 1) },
  { id: "toggle-h2", group: "basic", title: "收合標題 2", description: "可收合的中型標題。", keywords: ["toggle heading 2", "toggle h2", "collapsible heading", "收合標題", "摺疊標題", "2"], icon: G.h2, run: (e) => insertToggleHeading(e, 2) },
  { id: "toggle-h3", group: "basic", title: "收合標題 3", description: "可收合的小型標題。", keywords: ["toggle heading 3", "toggle h3", "collapsible heading", "收合標題", "摺疊標題", "3"], icon: G.h3, run: (e) => insertToggleHeading(e, 3) },
  { id: "columns-2", group: "basic", title: "2 欄", description: "把內容並排成兩欄。", keywords: ["columns", "column", "2 columns", "two columns", "欄", "兩欄", "多欄"], icon: G.columns, run: (e) => insertColumns(e, 2) },
  { id: "columns-3", group: "basic", title: "3 欄", description: "把內容並排成三欄。", keywords: ["columns", "column", "3 columns", "three columns", "欄", "三欄", "多欄"], icon: G.columns, run: (e) => insertColumns(e, 3) },
  { id: "quote", hint: "\"", group: "basic", title: "引用", description: "引述一段文字。", keywords: ["quote", "quotes", "blockquote", "citation", "\"", "引用", "引言"], icon: G.quote, run: (e) => void e.chain().focus().toggleBlockquote().run() },
  { id: "divider", hint: "---", group: "basic", title: "分隔線", description: "用一條線區隔內容。", keywords: ["divider", "separator", "hr", "horizontal rule", "horizontal", "line", "---", "分隔", "分隔線"], icon: G.divider, run: (e) => void e.chain().focus().setHorizontalRule().run() },
  { id: "link-page", group: "basic", title: "連結到頁面", description: "連結到知識庫中的頁面。", keywords: ["link", "page", "reference", "mention", "連結", "引用頁面"], icon: G.link, run: (e) => void e.chain().focus().insertContent("[[").run() },
  { id: "callout", group: "basic", title: "標註", description: "讓文字更醒目。", keywords: ["callout", "note", "info", "highlight", "標註", "提示"], icon: G.callout, run: (e) => void e.chain().focus().insertContent({ type: "callout", attrs: { icon: "💡" }, content: [{ type: "paragraph" }] }).run() },

  { id: "image", group: "media", title: "圖片", description: "上傳或內嵌圖片。", keywords: ["image", "photo", "picture", "img", "upload", "圖片", "相片", "照片"], icon: G.image, run: (_e, c) => c.pickImage() },
  { id: "file", group: "media", title: "檔案", description: "上傳檔案附件（10 MB 以內）。", keywords: ["file", "attachment", "upload", "pdf", "檔案", "附件", "上傳"], icon: G.page, run: (_e, c) => c.pickFile() },
  { id: "bookmark", group: "media", title: "書籤", description: "把網址做成預覽卡片。", keywords: ["bookmark", "link preview", "url", "書籤", "網址", "連結卡片"], icon: G.link, run: (e) => void e.chain().focus().insertContent({ type: "bookmark" }).run() },
  { id: "embed", group: "media", title: "嵌入", description: "嵌入影片、設計稿或文件（限允許的網站）。", keywords: ["embed", "iframe", "video", "youtube", "figma", "嵌入", "影片"], icon: G.external, run: (e) => void e.chain().focus().insertContent({ type: "embed" }).run() },
  { id: "code", hint: "```", group: "media", title: "程式碼", description: "記錄一段程式碼。", keywords: ["code", "codeblock", "```", "snippet", "程式碼", "程式"], icon: G.code, run: (e) => void e.chain().focus().toggleCodeBlock().run() },

  { id: "math", group: "media", title: "公式", description: "用 KaTeX 排版數學公式。", keywords: ["math", "latex", "katex", "equation", "formula", "公式", "數學", "方程式"], icon: G.math, run: (e) => void e.chain().focus().insertContent({ type: "mathBlock", attrs: { latex: "" } }).run() },
  { id: "mermaid", group: "media", title: "圖表", description: "用 Mermaid 語法畫流程圖與時序圖。", keywords: ["mermaid", "diagram", "flowchart", "chart", "sequence", "圖表", "流程圖", "時序圖"], icon: G.diagram, run: (e) => void e.chain().focus().insertContent({ type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: "graph TD\n  A[開始] --> B[完成]" }] }).run() },

  inlineDb("table", "db-table", "表格檢視", "在這頁新增資料庫，以表格顯示。", G.viewTable, ["table", "表格"]),
  inlineDb("board", "db-board", "看板檢視", "在這頁新增資料庫，以看板顯示。", G.viewBoard, ["board", "kanban", "看板"]),
  inlineDb("gallery", "db-gallery", "圖庫檢視", "在這頁新增資料庫，以圖庫顯示。", G.viewGallery, ["gallery", "圖庫"]),
  inlineDb("list", "db-list", "清單檢視", "在這頁新增資料庫，以清單顯示。", G.multiSelect, ["list", "清單"]),
  inlineDb("calendar", "db-calendar", "日曆檢視", "在這頁新增資料庫，以日曆顯示。", G.calendar, ["calendar", "日曆", "月曆"]),
  inlineDb("timeline", "db-timeline", "時間軸檢視", "在這頁新增資料庫，以時間軸顯示。", G.viewTimeline, ["timeline", "gantt", "時間軸", "甘特"]),
  { id: "task-chip", group: "inline", title: "任務", description: "插入任務或 Issue 的即時狀態晶片。", keywords: ["task", "issue", "todo", "ticket", "任務", "工作項"], icon: G.task, run: (_e, c) => c.openTaskPicker() },
  { id: "synced-new", group: "advanced", title: "同步區塊", description: "建立內容會同步到所有副本的區塊。", keywords: ["synced", "sync", "transclusion", "同步區塊", "同步"], icon: G.sync, run: (_e, c) => c.createSyncedBlock() },
  { id: "synced-existing", group: "advanced", title: "插入既有的同步區塊", description: "把別處的同步區塊放到這一頁。", keywords: ["synced", "existing", "copy", "同步區塊", "既有"], icon: G.sync, run: (_e, c) => c.openSyncedPicker() },
  { id: "db-link", group: "database", title: "連結資料庫檢視", description: "嵌入既有資料庫的檢視。", keywords: ["linked", "link", "database", "view", "連結資料庫", "嵌入"], icon: G.database, run: (_e, c) => c.openDatabasePicker() },
  { id: "project-tasks-link", group: "database", title: "專案任務視圖", description: "嵌入專案的即時任務清單。", keywords: ["tasks", "project", "linked", "workitems", "專案任務", "任務清單", "嵌入"], icon: G.task, run: (_e, c) => c.openProjectTasksPicker() },

  { id: "mention", group: "inline", title: "提及頁面", description: "提及知識庫中的頁面。", keywords: ["mention", "@", "page", "提及", "引用"], icon: G.mention, run: (e) => void e.chain().focus().insertContent("@").run() },
  { id: "date", group: "inline", title: "日期", description: "插入今天的日期。", keywords: ["date", "today", "time", "reminder", "日期", "今天"], icon: G.calendar, run: (e) => void e.chain().focus().insertContent(today()).run() },

  { id: "time", group: "inline", title: "時間", description: "插入目前的時間。", keywords: ["time", "now", "clock", "時間", "現在"], icon: G.calendar, run: (e) => void e.chain().focus().insertContent(`${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`).run() },
  { id: "delete", group: "action", searchOnly: true, title: "刪除", description: "刪除這個區塊。", keywords: ["delete", "remove", "刪除", "移除"], icon: G.remove, run: (e) => { const { pos, node } = currentBlock(e); e.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run(); } },
  { id: "duplicate", group: "action", searchOnly: true, title: "建立副本", description: "在下方複製這個區塊。", keywords: ["duplicate", "copy", "複製", "副本"], icon: G.duplicate, run: (e) => { const { pos, node } = currentBlock(e); e.chain().focus().insertContentAt(pos + node.nodeSize, withoutBlockIds(node.toJSON())).run(); } },
  ...COLOR_ITEMS,
  { id: "toc", group: "advanced", title: "目錄", description: "顯示這頁所有標題。", keywords: ["toc", "table of contents", "contents", "outline", "目錄", "大綱"], icon: G.tree, run: (e) => void e.chain().focus().insertContent({ type: "tableOfContents" }).run() },
];

const GROUP_LABEL: Record<string, string> = { basic: "基本區塊", media: "媒體", database: "資料庫", inline: "行內", advanced: "進階區塊", action: "動作", color: "顏色" };

export function filterSlashItems(query: string, ctx: SlashContext): SlashItem[] {
  // 全形轉半形（輸入法可能打出「１」）；再按一次 / 變成 //1 時，開頭多餘的 / 一律忽略（Notion 的 /1、//1 都是標題 1）。
  const q = query.normalize("NFKC").trim().toLowerCase().replace(/^\/+/, "");
  const enabled = SLASH_ITEMS.filter((i) => !i.enabled || i.enabled(ctx));
  if (!q) return enabled.filter((i) => !i.searchOnly);
  const score = (i: SlashItem) => {
    const title = i.title.toLowerCase();
    if (title === q || i.keywords.includes(q)) return 0;
    if (title.startsWith(q) || i.keywords.some((k) => k.startsWith(q))) return 1;
    if (title.includes(q) || i.keywords.some((k) => k.includes(q))) return 2;
    return 3;
  };
  return enabled.filter((i) => score(i) < 3).sort((a, b) => score(a) - score(b));
}

function SlashList({ items, active, onPick }: { items: SlashItem[]; active: number; onPick: (i: number) => void }) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => activeRef.current?.scrollIntoView({ block: "nearest" }), [active]);
  let lastGroup = "";
  return (
    <SuggestionPanel label={t("kb.slash.label")}>
      {items.map((item, i) => {
        const header = item.group !== lastGroup ? GROUP_LABEL[item.group] : null;
        lastGroup = item.group;
        const Icon = item.icon;
        return (
          <div key={item.id}>
            {header && <div className="px-2 pb-1 pt-2 text-xs text-muted-foreground">{header}</div>}
            {/* 精簡列（Notion 2025 的「/」選單）：小圖示、名稱、右側 Markdown 快捷鍵；說明放在無障礙名稱裡。 */}
            <SuggestionOption innerRef={i === active ? activeRef : undefined} active={i === active} onPick={() => onPick(i)} className="gap-2.5">
              <Icon size={18} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{item.title}<span className="sr-only">：{item.description}</span></span>
              {item.hint && <kbd className="shrink-0 font-sans text-xs text-muted-foreground">{item.hint}</kbd>}
            </SuggestionOption>
          </div>
        );
      })}
      <div className="mt-1 flex items-center justify-between border-t border-border px-2 pt-1.5 pb-0.5 text-xs text-muted-foreground">
        <span>{t("kb.slash.close")}</span>
        <kbd className="font-sans">esc</kbd>
      </div>
    </SuggestionPanel>
  );
}

function renderer() {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let props: SuggestionProps<SlashItem> | null = null;
  let active = 0;

  const draw = () => {
    if (!root || !props || !host) return;
    if (props.items.length === 0) {
      host.style.display = "none";
      return;
    }
    host.style.display = "block";
    const rect = props.clientRect?.();
    if (rect) {
      // 以看得到的區域定位（mobile-tablet.md 第 8 節）：手機的螢幕鍵盤開著時，選單不會落在鍵盤底下。
      const { left, top } = placeFloating(rect, { w: 320, h: Math.min(330, 36 * props.items.length + 72) });
      host.style.left = `${left}px`;
      host.style.top = `${top}px`;
    }
    root.render(<SlashList items={props.items} active={active} onPick={(i) => props?.command(props.items[i]!)} />);
  };

  return {
    onStart(p: SuggestionProps<SlashItem>) {
      props = p;
      active = 0;
      host = document.createElement("div");
      host.style.position = "fixed";
      host.style.zIndex = "60";
      document.body.appendChild(host);
      root = createRoot(host);
      draw();
    },
    onUpdate(p: SuggestionProps<SlashItem>) {
      props = p;
      active = 0;
      draw();
    },
    onKeyDown({ event }: SuggestionKeyDownProps) {
      if (!props || props.items.length === 0) return false;
      if (event.key === "ArrowDown") { active = (active + 1) % props.items.length; draw(); return true; }
      if (event.key === "ArrowUp") { active = (active - 1 + props.items.length) % props.items.length; draw(); return true; }
      if (event.key === "Enter" || event.key === "Tab") { props.command(props.items[active]!); return true; }
      return event.key === "Escape";
    },
    onExit() {
      root?.unmount();
      host?.remove();
      root = null;
      host = null;
      props = null;
    },
  };
}

export const SlashCommand = Extension.create<{ getContext: () => SlashContext }>({
  name: "slashCommand",
  addOptions() {
    return { getContext: () => ({ canCreatePage: false, pickImage() {}, pickFile() {}, openDatabasePicker() {}, openProjectTasksPicker() {}, openTaskPicker() {}, createSyncedBlock() {}, openSyncedPicker() {}, async createSubpage() { return null; }, async createInlineDatabase() { return null; } }) };
  },
  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem>({
        editor: this.editor,
        char: "/",
        pluginKey: new PluginKey("slashCommand"),
        allowSpaces: true,
        // 程式碼區塊裡的 / 就是 /。
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => filterSlashItems(query, this.options.getContext()),
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: SlashItem }) => {
          editor.chain().focus().deleteRange(range).run();
          void props.run(editor, this.options.getContext());
        },
        render: renderer,
      }),
    ];
  },
});
