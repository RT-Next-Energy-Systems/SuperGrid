// 「轉換為」（Notion 的 Turn into）：浮動工具列與區塊選單共用的區塊類型清單。
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { G, type Glyph } from "../../components/app/glyphs";
import { t } from "../../i18n";

export interface TurnItem {
  id: string;
  label: () => string;
  icon: Glyph;
  active: (e: Editor) => boolean;
  run: (e: Editor) => void;
}

export const TURN_INTO: TurnItem[] = [
  { id: "text", label: () => t("kb.turn.text"), icon: G.text, active: (e) => e.isActive("paragraph") && !e.isActive("bulletList") && !e.isActive("orderedList") && !e.isActive("taskList") && !e.isActive("blockquote") && !e.isActive("callout") && !e.isActive("details"), run: (e) => void e.chain().focus().clearNodes().setParagraph().run() },
  { id: "h1", label: () => t("kb.turn.h1"), icon: G.h1, active: (e) => e.isActive("heading", { level: 1 }), run: (e) => void e.chain().focus().setHeading({ level: 1 }).run() },
  { id: "h2", label: () => t("kb.turn.h2"), icon: G.h2, active: (e) => e.isActive("heading", { level: 2 }), run: (e) => void e.chain().focus().setHeading({ level: 2 }).run() },
  { id: "h3", label: () => t("kb.turn.h3"), icon: G.h3, active: (e) => e.isActive("heading", { level: 3 }), run: (e) => void e.chain().focus().setHeading({ level: 3 }).run() },
  { id: "h4", label: () => t("kb.turn.h4"), icon: G.h4, active: (e) => e.isActive("heading", { level: 4 }), run: (e) => void e.chain().focus().setHeading({ level: 4 }).run() },
  { id: "todo", label: () => t("kb.turn.todo"), icon: G.task, active: (e) => e.isActive("taskList"), run: (e) => void e.chain().focus().toggleTaskList().run() },
  { id: "bullet", label: () => t("kb.turn.bullet"), icon: G.bulletList, active: (e) => e.isActive("bulletList"), run: (e) => void e.chain().focus().toggleBulletList().run() },
  { id: "number", label: () => t("kb.turn.number"), icon: G.orderedList, active: (e) => e.isActive("orderedList"), run: (e) => void e.chain().focus().toggleOrderedList().run() },
  { id: "toggle", label: () => t("kb.turn.toggle"), icon: G.chevronRight, active: (e) => e.isActive("details"), run: (e) => void (e.isActive("details") ? e.chain().focus().unsetDetails().run() : e.chain().focus().setDetails().updateAttributes("details", { open: true }).run()) },
  { id: "quote", label: () => t("kb.turn.quote"), icon: G.quote, active: (e) => e.isActive("blockquote"), run: (e) => void e.chain().focus().toggleBlockquote().run() },
  { id: "code", label: () => t("kb.turn.code"), icon: G.code, active: (e) => e.isActive("codeBlock"), run: (e) => void e.chain().focus().toggleCodeBlock().run() },
  { id: "callout", label: () => t("kb.turn.callout"), icon: G.callout, active: (e) => e.isActive("callout"), run: (e) => void (e.isActive("callout") ? e.chain().focus().lift("callout").run() : e.chain().focus().wrapIn("callout").run()) },
];

/** 目前選取所在的區塊名稱（浮動工具列的「轉換為」按鈕上顯示）。 */
export function currentTurnLabel(e: Editor): string {
  const hit = [...TURN_INTO].reverse().find((i) => i.id !== "text" && i.active(e)) ?? TURN_INTO[0]!;
  return hit.label();
}

/** 把游標移進指定位置的區塊（區塊選單的操作都以「游標所在的區塊」為準）。 */
export function selectBlockAt(e: Editor, pos: number) {
  const $pos = e.state.doc.resolve(Math.min(pos + 1, e.state.doc.content.size));
  e.view.dispatch(e.state.tr.setSelection(TextSelection.near($pos)));
}
