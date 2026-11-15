// 區塊把手（Notion）：滑過區塊時，左側出現「+」（在下方新增並開啟「/」選單）與「⋮⋮」（拖曳移動；點一下開區塊選單：轉換為、複製、刪除）。
// 拖曳可跨層（清單項目、收合清單、標註、引用裡的區塊都能拖進拖出）。觸控裝置沒有滑過，不顯示；改用「/」選單與浮動工具列。
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { MenuItem, MenuSeparator, Popover } from "../../components/app/Popover";
import { t } from "../../i18n";
import { TURN_INTO, selectBlockAt } from "./turnInto";

const handleBtn =
  "inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none";

export function BlockHandle({ editor }: { editor: Editor }) {
  const current = useRef<{ node: PMNode | null; pos: number }>({ node: null, pos: -1 });
  const [menu, setMenu] = useState<{ anchor: HTMLElement; pos: number } | null>(null);
  const [turnOpen, setTurnOpen] = useState(false);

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
              setTurnOpen(false);
              setMenu({ anchor: e.currentTarget, pos });
            }}
          >
            <G.grip size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      </DragHandle>
      {menu && (
        <Popover anchor={menu.anchor} open onClose={() => setMenu(null)} width={208} label={t("kb.block.menu")}>
          {turnOpen ? (
            <>
              <MenuItem icon={<G.chevronLeft size={16} />} onClick={() => setTurnOpen(false)}>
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
            <>
              <MenuItem icon={<G.turnInto size={16} />} onClick={() => setTurnOpen(true)}>
                {t("kb.turnInto")}
              </MenuItem>
              <MenuItem
                icon={<G.duplicate size={16} />}
                onClick={() => {
                  const node = nodeAt(menu.pos);
                  if (node) editor.chain().focus().insertContentAt(menu.pos + node.nodeSize, node.toJSON()).run();
                  setMenu(null);
                }}
              >
                {t("kb.block.duplicate")}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                danger
                icon={<G.remove size={16} />}
                onClick={() => {
                  const node = nodeAt(menu.pos);
                  if (node) editor.chain().focus().deleteRange({ from: menu.pos, to: menu.pos + node.nodeSize }).run();
                  setMenu(null);
                }}
              >
                {t("kb.block.delete")}
              </MenuItem>
            </>
          )}
        </Popover>
      )}
    </>
  );
}
