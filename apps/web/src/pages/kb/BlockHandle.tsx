// 區塊把手（Notion）：滑過區塊時，左側出現「+」（在下方新增並開啟「/」選單）與「⋮⋮」（拖曳移動；點一下開區塊選單：轉換為、顏色、複製、刪除）。
// 拖曳可跨層（清單項目、收合清單、標註、引用裡的區塊都能拖進拖出）。觸控裝置沒有滑過，不顯示；改用「/」選單與浮動工具列。
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { errorMessage } from "../../i18n";
import { api } from "../../lib/api";
import { toMarkdown } from "./exportMarkdown";
import { G } from "../../components/app/glyphs";
import { MenuItem, MenuSeparator, Popover } from "../../components/app/Popover";
import { t } from "../../i18n";
import { ColorRows } from "./BubbleToolbar";
import { blockColor, blockLinkHash, canLinkBlock, setBlockColor, withoutBlockIds } from "./layout";
import { copyText } from "../../lib/clipboard";
import { showToast } from "../../lib/toast";
import { countWords } from "../../lib/wordCount";
import { TURN_INTO, selectBlockAt } from "./turnInto";
import { isCommitEnter } from "../../lib/keys";

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

/** 區塊選單最上面的類型名稱（Notion 會寫「文字」「標題 1」…）。 */
const TYPE_TO_TURN: Record<string, string> = { paragraph: "text", taskList: "todo", bulletList: "bullet", orderedList: "number", details: "toggle", blockquote: "quote", codeBlock: "code", callout: "callout" };
function blockLabel(node: PMNode | null | undefined): string | null {
  if (!node) return null;
  const id = node.type.name === "heading" ? `h${node.attrs.level}` : TYPE_TO_TURN[node.type.name];
  return TURN_INTO.find((i) => i.id === id)?.label() ?? null;
}

const handleBtn =
  "inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function BlockHandle({ editor }: { editor: Editor }) {
  const current = useRef<{ node: PMNode | null; pos: number }>({ node: null, pos: -1 });
  const [menu, setMenu] = useState<{ anchor: HTMLElement; pos: number } | null>(null);
  const [sub, setSub] = useState<"turn" | "color" | "move" | null>(null);

  const nodeAt = (pos: number) => editor.state.doc.nodeAt(pos);

  function addBelow() {
    const { node, pos } = current.current;
    if (!node || pos < 0) return;
    const end = pos + node.nodeSize;
    // 在下方插入「/」開頭的空段落，游標放在「/」後面，「/」選單就開了。
    editor.chain().insertContentAt(end, { type: "paragraph", content: [{ type: "text", text: "/" }] }).focus(end + 2).run();
  }

  return (
    <>
      <DragHandle
        editor={editor}
        nested
        className="pointer-coarse:hidden print:hidden"
        onNodeChange={({ node, pos }) => {
          current.current = { node, pos };
        }}
      >
        <div className="flex items-center gap-0.5 pr-1">
          <button type="button" className={handleBtn} aria-label={t("kb.block.add")} title={t("kb.block.add")} onClick={addBelow}>
            <G.add size={16} strokeWidth={1.5} aria-hidden />
          </button>
          <button
            type="button"
            className={`${handleBtn} cursor-grab active:cursor-grabbing`}
            aria-haspopup="menu"
            aria-label={t("kb.block.menu")}
            title={t("kb.block.menu")}
            onClick={(e) => {
              const { pos } = current.current;
              if (pos < 0) return;
              setSub(null);
              setMenu({ anchor: e.currentTarget, pos });
            }}
          >
            <G.grip size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      </DragHandle>
      {menu && (
        <Popover anchor={menu.anchor} open onClose={() => setMenu(null)} width={208} label={t("kb.block.menu")}>
          {sub === "move" ? (
            <MoveBlock
              onBack={() => setSub(null)}
              onPick={async (target) => {
                const pos = menu.pos;
                const node = nodeAt(pos);
                setMenu(null);
                if (!node) return;
                // Notion 的「移動至」：內容以 Markdown 附加到目標頁最後（經協作服務寫入，對方開著也安全），成功後才從這頁移除。
                const markdown = toMarkdown({ type: "doc", content: [withoutBlockIds(node.toJSON())] } as never).trim();
                if (!markdown) return showToast({ tone: "error", message: t("kb.block.moveEmpty") });
                const res = await api("POST", `/kb/pages/${target.id}/append`, { markdown });
                if (!res.ok) return showToast({ tone: "error", message: errorMessage(res.error) });
                const now = editor.state.doc.nodeAt(pos);
                if (now === node) editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
                showToast({ message: t("kb.block.moved", { title: target.title || t("kb.untitled") }) });
              }}
            />
          ) : sub === "color" ? (
            <>
              <MenuItem icon={<G.chevronLeft size={16} />} onClick={() => setSub(null)}>
                {t("kb.color")}
              </MenuItem>
              <MenuSeparator />
              <div className="flex flex-col gap-2 p-1">
                <ColorRows text={blockColor(editor, menu.pos, "textColor")} bg={blockColor(editor, menu.pos, "bgColor")} onPick={(kind, c) => { setBlockColor(editor, menu.pos, kind, c); setMenu(null); }} />
              </div>
            </>
          ) : sub === "turn" ? (
            <>
              <MenuItem icon={<G.chevronLeft size={16} />} onClick={() => setSub(null)}>
                {t("kb.turnInto")}
              </MenuItem>
              <MenuSeparator />
              {TURN_INTO.map((i) => {
                const Icon = i.icon;
                return (
                  <MenuItem
                    key={i.id}
                    icon={<Icon size={16} strokeWidth={1.5} />}
                    onClick={() => {
                      selectBlockAt(editor, menu.pos);
                      i.run(editor);
                      setMenu(null);
                    }}
                  >
                    {i.label()}
                  </MenuItem>
                );
              })}
            </>
          ) : (
            <BlockActions
              label={blockLabel(nodeAt(menu.pos))}
              count={t("kb.block.count", { words: countWords(nodeAt(menu.pos)?.textContent ?? ""), chars: (nodeAt(menu.pos)?.textContent ?? "").length })}
              actions={[
                { id: "turn", label: t("kb.turnInto"), icon: G.turnInto, run: () => setSub("turn") },
                ...(nodeAt(menu.pos)?.textContent && nodeAt(menu.pos)?.type.name !== "codeBlock" ? [{ id: "color", label: t("kb.color"), icon: G.palette, run: () => setSub("color") }] : []),
                ...(canLinkBlock(nodeAt(menu.pos)) ? [{ id: "link", label: t("kb.block.copyLink"), icon: G.link, run: () => {
                  const hash = blockLinkHash(editor, menu.pos);
                  setMenu(null);
                  if (hash) void copyText(`${window.location.origin}${window.location.pathname}${hash}`).then((ok) => ok && showToast({ message: t("kb.block.linkCopied") }));
                } }] : []),
                { id: "duplicate", label: t("kb.block.duplicate"), icon: G.duplicate, hint: `${MOD}+D`, run: () => {
                  const node = nodeAt(menu.pos);
                  if (node) editor.chain().focus().insertContentAt(menu.pos + node.nodeSize, withoutBlockIds(node.toJSON())).run();
                  setMenu(null);
                } },
                { id: "move", label: t("page.moveTo"), icon: G.move, run: () => setSub("move") },
                { id: "delete", label: t("kb.block.delete"), icon: G.remove, danger: true, run: () => {
                  const node = nodeAt(menu.pos);
                  if (node) editor.chain().focus().deleteRange({ from: menu.pos, to: menu.pos + node.nodeSize }).run();
                  setMenu(null);
                } },
                // 搜尋時也找得到「轉換為」的各種類型（Notion：在區塊選單打「標題」直接轉換）。
                ...TURN_INTO.map((i) => ({ id: `turn-${i.id}`, label: `${t("kb.turnInto")}：${i.label()}`, icon: i.icon, searchOnly: true, run: () => { selectBlockAt(editor, menu.pos); i.run(editor); setMenu(null); } })),
              ]}
            />
          )}
        </Popover>
      )}
    </>
  );
}

/** 「移動至」：搜尋要移過去的頁面。 */
function MoveBlock({ onBack, onPick }: { onBack: () => void; onPick: (page: { id: string; title: string }) => void }) {
  const [q, setQ] = useState("");
  const [pages, setPages] = useState<{ id: string; title: string; spaceName: string | null }[] | null>(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const res = await api<{ pages: { id: string; title: string; spaceName: string | null }[] }>("GET", `/kb/search?q=${encodeURIComponent(q)}`);
      if (live) setPages(res.ok ? res.data.pages.slice(0, 8) : []);
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);
  return (
    <>
      <MenuItem icon={<G.chevronLeft size={16} />} onClick={onBack}>
        {t("page.moveTo")}
      </MenuItem>
      <MenuSeparator />
      <div className="p-1">
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("kb.block.moveSearch")} aria-label={t("kb.block.moveSearch")} className="h-8" />
      </div>
      {pages?.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("kb.block.moveNone")}</p>}
      {pages?.map((p) => (
        <MenuItem key={p.id} icon={<G.page size={16} />} onClick={() => onPick(p)}>
          <span className="block truncate">{p.title || t("kb.untitled")}</span>
          {p.spaceName && <span className="block truncate text-xs text-muted-foreground">{p.spaceName}</span>}
        </MenuItem>
      ))}
    </>
  );
}

interface BlockAction { id: string; label: string; icon: typeof G.add; hint?: string; danger?: boolean; searchOnly?: boolean; run: () => void }

/** 區塊選單的主層（Notion）：最上面「搜尋動作…」，下面是類型名稱、動作與字數；搜尋時連「轉換為」的類型一起找。 */
function BlockActions({ label, count, actions }: { label: string | null; count: string; actions: BlockAction[] }) {
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const shown = query ? actions.filter((a) => a.label.toLowerCase().includes(query) || a.id.includes(query)) : actions.filter((a) => !a.searchOnly);
  const item = (a: BlockAction) => {
    const Icon = a.icon;
    return (
      <MenuItem key={a.id} danger={a.danger} icon={<Icon size={16} />} trailing={a.hint ? <kbd className="text-xs text-muted-foreground">{a.hint}</kbd> : undefined} onClick={a.run}>
        {a.label}
      </MenuItem>
    );
  };
  return (
    <>
      <div className="p-1">
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (isCommitEnter(e) && shown[0]) { e.preventDefault(); shown[0].run(); } }}
          placeholder={t("kb.block.searchActions")}
          aria-label={t("kb.block.searchActions")}
          className="h-8"
        />
      </div>
      {query ? (
        shown.length ? shown.map(item) : <p className="px-2 py-1 text-xs text-muted-foreground">{t("kb.block.noAction")}</p>
      ) : (
        <>
          {label && <p className="px-2 pb-0.5 pt-1 text-xs text-muted-foreground">{label}</p>}
          {shown.filter((a) => !a.danger).map(item)}
          <MenuSeparator />
          {shown.filter((a) => a.danger).map(item)}
          <MenuSeparator />
          <p className="px-2 py-1 text-xs tabular-nums text-muted-foreground">{count}</p>
        </>
      )}
    </>
  );
}
