// 選字後彈出的浮動工具列（Notion 的 Bubble menu）：轉換為、粗體、斜體、底線、刪除線、行內程式碼、螢光標示、連結。
// 取代舊的黏頂格式工具列。連結在工具列內輸入網址（不用 window.prompt）；Cmd/Ctrl+K 也開同一個輸入。
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEffect, useRef, useState } from "react";
import { G, type Glyph } from "../../components/app/glyphs";
import { t } from "../../i18n";
import { TURN_INTO, currentTurnLabel } from "./turnInto";

const btn =
  "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-pressed:bg-accent aria-pressed:text-foreground pointer-coarse:size-10";

/** 沒有通訊協定的網址補上 https://（mailto:、tel: 等有協定的不動）。 */
export function normalizeUrl(input: string): string {
  const v = input.trim();
  if (!v) return "";
  return /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("/") || v.startsWith("#") ? v : `https://${v}`;
}

type MarkName = "bold" | "italic" | "underline" | "strike" | "code" | "highlight";

function Mark({ editor, mark, label, icon: Icon }: { editor: Editor; mark: MarkName; label: string; icon: Glyph }) {
  const on = useEditorState({ editor, selector: ({ editor: e }) => e.isActive(mark) });
  const run = () => {
    const c = editor.chain().focus();
    switch (mark) {
      case "bold":
        return void c.toggleBold().run();
      case "italic":
        return void c.toggleItalic().run();
      case "underline":
        return void c.toggleUnderline().run();
      case "strike":
        return void c.toggleStrike().run();
      case "code":
        return void c.toggleCode().run();
      case "highlight":
        return void c.toggleHighlight().run();
    }
  };
  return (
    <button type="button" className={btn} aria-label={label} title={label} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <Icon size={16} strokeWidth={1.5} aria-hidden />
    </button>
  );
}

export function BubbleToolbar({ editor, linkOpen, setLinkOpen }: { editor: Editor; linkOpen: boolean; setLinkOpen: (open: boolean) => void }) {
  const [turnOpen, setTurnOpen] = useState(false);
  const [url, setUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const label = useEditorState({ editor, selector: ({ editor: e }) => currentTurnLabel(e) });
  const hasLink = useEditorState({ editor, selector: ({ editor: e }) => e.isActive("link") });

  useEffect(() => {
    if (!linkOpen) return;
    setTurnOpen(false);
    setUrl((editor.getAttributes("link").href as string | undefined) ?? "");
    requestAnimationFrame(() => input.current?.focus());
  }, [linkOpen, editor]);

  // 選取收起（點到別處）後，連結輸入與下拉也跟著收起。
  useEffect(() => {
    const onSel = () => {
      if (editor.state.selection.empty && !input.current?.contains(document.activeElement)) {
        setLinkOpen(false);
        setTurnOpen(false);
      }
    };
    editor.on("selectionUpdate", onSel);
    return () => void editor.off("selectionUpdate", onSel);
  }, [editor, setLinkOpen]);

  function applyLink() {
    const href = normalizeUrl(url);
    const c = editor.chain().focus().extendMarkRange("link");
    (href ? c.setLink({ href }) : c.unsetLink()).run();
    setLinkOpen(false);
  }

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8, shift: { padding: 8 } }}
      shouldShow={({ editor: e, state, from, to, element }) => {
        if (!e.isEditable) return false;
        if (element.contains(document.activeElement)) return true;
        return from !== to && !(state.selection instanceof NodeSelection) && !e.isActive("codeBlock") && e.view.hasFocus();
      }}
      className="z-30 flex max-w-[calc(100vw-16px)] items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
    >
      {linkOpen ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <input
            ref={input}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setLinkOpen(false);
                editor.commands.focus();
              }
            }}
            placeholder={t("kb.link.url")}
            aria-label={t("kb.link.url")}
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            className="h-8 w-56 max-w-[60vw] rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-10"
          />
          <button type="submit" className={btn} aria-label={t("kb.link.apply")} title={t("kb.link.apply")}>
            <G.check size={16} aria-hidden />
          </button>
          {hasLink && (
            <button
              type="button"
              className={btn}
              aria-label={t("kb.link.remove")}
              title={t("kb.link.remove")}
              onClick={() => {
                editor.chain().focus().extendMarkRange("link").unsetLink().run();
                setLinkOpen(false);
              }}
            >
              <G.remove size={16} aria-hidden />
            </button>
          )}
        </form>
      ) : (
        <>
          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={turnOpen}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setTurnOpen((v) => !v)}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-sm hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:h-10"
            >
              <span className="max-w-24 truncate">{label}</span>
              <G.chevronDown size={14} aria-hidden className="text-muted-foreground" />
            </button>
            {turnOpen && (
              <div role="menu" aria-label={t("kb.turnInto")} className="absolute left-0 top-full z-40 mt-1 w-44 rounded-lg border border-border bg-popover p-1 shadow-lg">
                <div className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">{t("kb.turnInto")}</div>
                {TURN_INTO.map((i) => {
                  const Icon = i.icon;
                  const on = i.active(editor);
                  return (
                    <button
                      key={i.id}
                      type="button"
                      role="menuitem"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        i.run(editor);
                        setTurnOpen(false);
                      }}
                      className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none pointer-coarse:min-h-10"
                    >
                      <Icon size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{i.label()}</span>
                      {on && <G.check size={14} aria-hidden />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
          <Mark editor={editor} mark="bold" label={t("kb.bold")} icon={G.bold} />
          <Mark editor={editor} mark="italic" label={t("kb.italic")} icon={G.italic} />
          <Mark editor={editor} mark="underline" label={t("kb.underline")} icon={G.underline} />
          <Mark editor={editor} mark="strike" label={t("kb.strike")} icon={G.strike} />
          <Mark editor={editor} mark="code" label={t("kb.inlineCode")} icon={G.code} />
          <Mark editor={editor} mark="highlight" label={t("kb.highlight")} icon={G.highlight} />
          <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
          <button type="button" className={btn} aria-label={t("kb.link")} title={`${t("kb.link")}（Ctrl+K）`} aria-pressed={hasLink} onMouseDown={(e) => e.preventDefault()} onClick={() => setLinkOpen(true)}>
            <G.link size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </>
      )}
    </BubbleMenu>
  );
}
