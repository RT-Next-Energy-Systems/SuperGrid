// 知識庫的技術區塊（KB-41）：KaTeX 公式（行內 `$...$`、區塊 `$$`）與 Mermaid 圖表（程式碼區塊語言為 mermaid 時的預覽）。
// KaTeX 與 Mermaid 都很大，只在頁面真的有這個區塊時才動態載入（NFR-6）；載入失敗或語法錯誤只在該區塊顯示說明，不影響編輯。
import { InputRule, Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { isDark } from "../../lib/theme";

// ---------- KaTeX ----------

let katexReady: Promise<typeof import("katex").default> | null = null;

function loadKatex() {
  katexReady ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([k]) => k.default);
  return katexReady;
}

/** 渲染成 HTML 字串；`trust: false`（預設）讓 \href、\url、\includegraphics 等指令無效，輸出可安全放進頁面。 */
function useKatex(latex: string, displayMode: boolean) {
  const [state, setState] = useState<{ html: string; error: string | null } | null>(null);
  useEffect(() => {
    let stale = false;
    if (!latex.trim()) {
      setState({ html: "", error: null });
      return;
    }
    loadKatex().then(
      (katex) => {
        if (stale) return;
        try {
          setState({ html: katex.renderToString(latex, { displayMode, throwOnError: true, trust: false, output: "html", strict: "ignore" }), error: null });
        } catch (e) {
          setState({ html: "", error: e instanceof Error ? e.message.replace(/^KaTeX parse error: /, "") : String(e) });
        }
      },
      () => !stale && setState({ html: "", error: t("kb.math.loadFailed") }),
    );
    return () => {
      stale = true;
    };
  }, [latex, displayMode]);
  return state;
}

function LatexInput({ value, block, onCommit, onCancel }: { value: string; block: boolean; onCommit: (v: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(value);
  const finished = useRef(false);
  const done = (save: boolean) => {
    if (finished.current) return;
    finished.current = true;
    if (save) onCommit(text.trim());
    else onCancel();
  };
  const common = {
    autoFocus: true,
    value: text,
    "aria-label": t("kb.math.edit"),
    placeholder: t("kb.math.placeholder"),
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: () => done(true),
    className: "w-full rounded-md border border-input bg-background px-2 py-1 font-mono text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
  };
  return block ? (
    <textarea
      {...common}
      rows={3}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          done(false);
        } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          done(true);
        }
      }}
    />
  ) : (
    <input
      {...common}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          done(false);
        } else if (e.key === "Enter") {
          e.preventDefault();
          done(true);
        }
      }}
    />
  );
}

function MathView({ node, updateAttributes, editor, selected }: ReactNodeViewProps) {
  const block = node.type.name === "mathBlock";
  const latex = String(node.attrs.latex ?? "");
  const [editing, setEditing] = useState(latex === "" && editor.isEditable);
  const rendered = useKatex(latex, block);
  const Tag = block ? "div" : "span";
  return (
    <NodeViewWrapper as={Tag} className={block ? "math-block" : "math-inline"} data-selected={selected || undefined}>
      <Tag contentEditable={false} className="contents">
        {editing && editor.isEditable ? (
          <LatexInput
            value={latex}
            block={block}
            onCommit={(v) => {
              setEditing(false);
              updateAttributes({ latex: v });
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <button
            type="button"
            disabled={!editor.isEditable}
            onClick={() => setEditing(true)}
            aria-label={t("kb.math.edit")}
            className={`cursor-pointer rounded-sm text-left hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-default ${block ? "block w-full overflow-x-auto py-2 text-center" : "inline px-0.5"}`}
          >
            {rendered?.error ? (
              <span role="alert" className="text-xs text-danger">
                {t("kb.math.error", { message: rendered.error })}
              </span>
            ) : rendered?.html ? (
              <span dangerouslySetInnerHTML={{ __html: rendered.html }} />
            ) : (
              <span className="text-sm text-muted-foreground">{latex ? "…" : t("kb.math.placeholder")}</span>
            )}
          </button>
        )}
      </Tag>
    </NodeViewWrapper>
  );
}

const latexAttr = {
  latex: { default: "", parseHTML: (el: HTMLElement) => el.getAttribute("data-latex") ?? "", renderHTML: (a: { latex: string }) => ({ "data-latex": a.latex }) },
};

/** 行內公式：輸入 `$E=mc^2$`（收尾的 $ 打下去就轉換；前後有空白的 `$5 … $6` 不轉換）。 */
export const MathInline = Node.create({
  name: "mathInline",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return latexAttr;
  },
  parseHTML() {
    return [{ tag: "span[data-math-inline]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes({ "data-math-inline": "" }, HTMLAttributes), String(node.attrs.latex)];
  },
  renderText({ node }) {
    return `$${String(node.attrs.latex)}$`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathView, { as: "span" });
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\$([^$\n]+)\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1]!;
          const before = range.from > 1 ? state.doc.textBetween(range.from - 1, range.from) : "";
          if (before === "$" || before === "\\" || /^\s|\s$/.test(latex)) return null;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
          return;
        },
      }),
    ];
  },
});

/** 區塊公式：在空白段落輸入 `$$` 加空白，或 `/公式`。Cmd/Ctrl+Enter 套用，Esc 取消。 */
export const MathBlock = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return latexAttr;
  },
  parseHTML() {
    return [{ tag: "div[data-math-block]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-math-block": "" }, HTMLAttributes), String(node.attrs.latex)];
  },
  renderText({ node }) {
    return `$$\n${String(node.attrs.latex)}\n$$`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathView);
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ chain, range }) => {
          chain().deleteRange(range).insertContent({ type: this.name, attrs: { latex: "" } }).run();
        },
      }),
    ];
  },
});

// ---------- Mermaid ----------

let mermaidReady: Promise<typeof import("mermaid").default> | null = null;
let mermaidTheme: "dark" | "default" | null = null;
let mermaidSeq = 0;

function loadMermaid() {
  mermaidReady ??= import("mermaid").then((m) => m.default);
  return mermaidReady;
}

/** 程式碼區塊語言為 mermaid 時，在區塊下方即時預覽圖表。`securityLevel: "strict"` 讓圖表內的腳本與 HTML 無效。 */
export function MermaidPreview({ code }: { code: string }) {
  const [state, setState] = useState<{ svg: string; error: string | null } | null>(null);
  useEffect(() => {
    let stale = false;
    if (!code.trim()) {
      setState({ svg: "", error: null });
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const mermaid = await loadMermaid();
        const theme = isDark() ? "dark" : "default";
        if (mermaidTheme !== theme) {
          mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme, fontFamily: "inherit" });
          mermaidTheme = theme;
        }
        const id = `sg-mermaid-${++mermaidSeq}`;
        const { svg } = await mermaid.render(id, code);
        if (!stale) setState({ svg, error: null });
      } catch (e) {
        // 解析失敗時 mermaid 會在 body 留下暫時節點，清掉。
        document.querySelectorAll('[id^="dsg-mermaid-"]').forEach((n) => n.remove());
        if (!stale) setState({ svg: "", error: e instanceof Error ? e.message.split("\n")[0]! : String(e) });
      }
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [code]);

  if (!state) return <p className="text-xs text-muted-foreground">{t("kb.mermaid.loading")}</p>;
  if (state.error)
    return (
      <p role="alert" className="text-xs text-danger">
        {t("kb.mermaid.error", { message: state.error })}
      </p>
    );
  if (!state.svg) return <p className="text-xs text-muted-foreground">{t("kb.mermaid.empty")}</p>;
  return <div className="mermaid-preview flex justify-center overflow-x-auto" dangerouslySetInnerHTML={{ __html: state.svg }} />;
}
