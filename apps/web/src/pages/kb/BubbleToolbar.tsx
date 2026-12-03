// 選字後彈出的浮動工具列（Notion 的 Bubble menu）：轉換為、粗體、斜體、底線、刪除線、行內程式碼、螢光標示、連結。
// 取代舊的黏頂格式工具列。連結在工具列內輸入網址（不用 window.prompt）；Cmd/Ctrl+K 也開同一個輸入。
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEffect, useRef, useState } from "react";
import { G, type Glyph } from "../../components/app/glyphs";
import { useDropdownPlacement } from "../../lib/useDropdownPlacement";
import { MenuItem } from "../../components/app/Popover";
import { t } from "../../i18n";
import { type ColorName, TEXT_COLORS, activeColor, setColor } from "./layout";
import { TURN_INTO, currentTurnLabel } from "./turnInto";

const btn =
  "ctl ctl-xs hit-ext inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:bg-accent aria-pressed:text-foreground";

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

/** 文字色與背景色（KB-49）：兩排具名色票；再按一次目前的顏色或「預設」清除。選字工具列與區塊選單共用同一套（UX-1）。 */
export function ColorRows({ text, bg, onPick }: { text: ColorName | null; bg: ColorName | null; onPick: (kind: "textColor" | "bgColor", color: ColorName | null) => void }) {
  const row = (kind: "textColor" | "bgColor", current: ColorName | null, label: string) => (
    <div role="group" aria-label={label} className="color-swatches flex flex-col gap-1">
      <div className="px-1 text-xs text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-1">
        <button type="button" aria-label={t("kb.color.default")} aria-pressed={current === null} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(kind, null)} className="hit-ext inline-flex size-7 items-center justify-center rounded-md border border-border text-xs hover:bg-accent pointer-coarse:size-9">
          A
        </button>
        {TEXT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={t(`kb.color.${c}`)}
            aria-pressed={current === c}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(kind, current === c ? null : c)}
            {...(kind === "textColor" ? { "data-color": c } : { "data-bg": c })}
            className={`hit-ext inline-flex size-7 items-center justify-center rounded-md border border-border text-sm font-medium pointer-coarse:size-9 ${current === c ? "ring-2 ring-ring" : ""}`}
          >
            A
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <>
      {row("textColor", text, t("kb.color.text"))}
      {row("bgColor", bg, t("kb.color.background"))}
    </>
  );
}

function ColorMenu({ editor, open, setOpen }: { editor: Editor; open: boolean; setOpen: (v: boolean) => void }) {
  const text = useEditorState({ editor, selector: ({ editor: e }) => activeColor(e, "textColor") });
  const bg = useEditorState({ editor, selector: ({ editor: e }) => activeColor(e, "bgColor") });
  const { ref: menuRef, placement } = useDropdownPlacement<HTMLDivElement>(open);
  return (
    <div>
      <button type="button" className={btn} aria-haspopup="menu" aria-expanded={open} aria-label={t("kb.color")} title={t("kb.color")} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        <G.palette size={16} strokeWidth={1.5} aria-hidden />
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("kb.color")}
          style={placement.maxHeight === undefined ? undefined : { maxHeight: placement.maxHeight }}
          className={`absolute left-0 z-40 flex w-68 max-w-[calc(100vw-24px)] flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-popover p-2 shadow-lg ${placement.up ? "bottom-full mb-1" : "top-full mt-1"}`}
        >
          <ColorRows text={text} bg={bg} onPick={(kind, c) => setColor(editor, kind, c)} />
        </div>
      )}
    </div>
  );
}

export function BubbleToolbar({ editor, linkOpen, setLinkOpen }: { editor: Editor; linkOpen: boolean; setLinkOpen: (open: boolean) => void }) {
  const [turnOpen, setTurnOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [url, setUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const label = useEditorState({ editor, selector: ({ editor: e }) => currentTurnLabel(e) });
  const { ref: turnRef, placement: turnPlacement } = useDropdownPlacement<HTMLDivElement>(turnOpen);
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
      className="z-30 flex max-w-[calc(100vw-32px)] flex-wrap items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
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
            className="ctl h-8 w-56 max-w-[60vw] rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          <div>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={turnOpen}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setTurnOpen((v) => !v)}
              className="ctl ctl-xs hit-ext inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="max-w-24 truncate">{label}</span>
              <G.chevronDown size={14} aria-hidden className="text-muted-foreground" />
            </button>
            {turnOpen && (
              <div
                ref={turnRef}
                role="menu"
                aria-label={t("kb.turnInto")}
                style={turnPlacement.maxHeight === undefined ? undefined : { maxHeight: turnPlacement.maxHeight }}
                className={`absolute left-0 z-40 w-44 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg ${turnPlacement.up ? "bottom-full mb-1" : "top-full mt-1"}`}
              >
                <div className="px-2 pb-1 pt-1.5 text-xs text-muted-foreground">{t("kb.turnInto")}</div>
                {TURN_INTO.map((i) => {
                  const Icon = i.icon;
                  const on = i.active(editor);
                  return (
                    <MenuItem
                      key={i.id}
                      keepFocus
                      icon={<Icon size={16} strokeWidth={1.5} />}
                      trailing={on ? <G.check size={14} aria-hidden /> : undefined}
                      onClick={() => {
                        i.run(editor);
                        setTurnOpen(false);
                      }}
                    >
                      {i.label()}
                    </MenuItem>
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
          <ColorMenu editor={editor} open={colorOpen} setOpen={(v) => (setColorOpen(v), v && setTurnOpen(false))} />
          <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
          <button type="button" className={btn} aria-label={t("kb.link")} title={`${t("kb.link")}（Ctrl+K）`} aria-pressed={hasLink} onMouseDown={(e) => e.preventDefault()} onClick={() => setLinkOpen(true)}>
            <G.link size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </>
      )}
    </BubbleMenu>
  );
}
