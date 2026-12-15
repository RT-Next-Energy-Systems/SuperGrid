"use client";
import { forwardRef, useId, useMemo, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { join, mergeRefs, useSafeLayoutEffect } from "./platform";
import { type Icon, useUI } from "./context";
import { EmptyState } from "./primitives";
import { Popover } from "./overlays";

export interface OrgChartNode {
  id: string;
  label: string;
  /** 上級的 id；省略、找不到或形成循環時視為最上層（森林結構可有多個最上層） */
  parentId?: string | null;
  /** 卡片第二行（例：「3 位成員」），用 .ui-muted-text 呈現 */
  description?: ReactNode;
  icon?: Icon;
}

export interface OrgChartProps extends Omit<HTMLAttributes<HTMLDivElement>, "onSelect"> {
  /** 扁平節點清單（每個節點最多一個上級），順序即同層左右順序 */
  nodes: OrgChartNode[];
  /** 圖的名稱（無障礙，必填） */
  label: string;
  selected?: string | null;
  /** 點卡片或在卡片上按 Enter／空白鍵 */
  onSelect?: (id: string) => void;
  /** 提供後，點卡片會在卡片旁開浮層（觸控為底部面板），內容例：成員清單＋「編輯」連結；Esc／點外面關閉並把焦點還給卡片 */
  renderPopover?: (node: OrgChartNode, close: () => void) => ReactNode;
  /** 沒有任何節點時顯示的內容（預設 labels.orgChartEmptyLabel） */
  empty?: ReactNode;
  /**
   * 圖比框大時的初始捲動位置（只在首次有節點時執行一次，之後不再自動捲動）：
   * `center`（預設）讓 `selected` 的卡片（沒有時為第一個最上層）置中可見；`none` 維持從左上角開始。
   */
  initialScroll?: "center" | "none";
}

interface Built {
  node: OrgChartNode;
  level: number;
  parent: string | null;
  kids: Built[];
}

/** 由扁平清單建森林：無效上級、自我參照與循環一律斷開成最上層，保證每個節點只出現一次 */
function buildForest(nodes: OrgChartNode[]): Built[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string, OrgChartNode[]>();
  const roots: OrgChartNode[] = [];
  for (const n of nodes) {
    const p = n.parentId;
    if (p && p !== n.id && byId.has(p)) {
      const list = kids.get(p) ?? [];
      list.push(n);
      kids.set(p, list);
    } else roots.push(n);
  }
  const seen = new Set<string>();
  const make = (n: OrgChartNode, level: number, parent: string | null): Built => {
    seen.add(n.id);
    const b: Built = { node: n, level, parent, kids: [] };
    for (const k of kids.get(n.id) ?? []) if (!seen.has(k.id)) b.kids.push(make(k, level + 1, n.id));
    return b;
  };
  // 先標出從正常最上層走得到的節點；走不到的（循環）由原順序中第一個遇到的節點斷開成最上層
  const reach = new Set<string>();
  const mark = (id: string) => {
    if (reach.has(id)) return;
    reach.add(id);
    for (const k of kids.get(id) ?? []) mark(k.id);
  };
  roots.forEach((n) => mark(n.id));
  const isRoot = new Set(roots.map((n) => n.id));
  const forest: Built[] = [];
  for (const n of nodes) if (!seen.has(n.id) && (isRoot.has(n.id) || !reach.has(n.id))) forest.push(make(n, 1, null));
  return forest;
}

/**
 * 組織圖（唯讀樹狀圖）：由上往下自動排列、上下級以連接線相連，寬度不足時在框內捲動。
 * 鍵盤（依畫面方向）：↓ 第一個下級、↑ 上級、←／→ 同一層的左右鄰居、Home／End 第一個／最後一個、Enter／空白鍵 選取並開浮層。
 * 關係由旁邊的表單編輯；本元件不提供拖曳。
 */
export const OrgChart = forwardRef<HTMLDivElement, OrgChartProps>(function OrgChart({ nodes, label, selected, onSelect, renderPopover, empty, initialScroll = "center", className, ...rest }, ref) {
  const ui = useUI();
  const uid = useId();
  const forest = useMemo(() => buildForest(nodes), [nodes]);
  const flat = useMemo(() => {
    const out: Built[] = [];
    const walk = (list: Built[]) => list.forEach((b) => { out.push(b); walk(b.kids); });
    walk(forest);
    return out;
  }, [forest]);
  // 同一層由左到右的順序（深度優先走訪的順序即畫面左右順序）
  const byLevel = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const b of flat) m.set(b.level, [...(m.get(b.level) ?? []), b.node.id]);
    return m;
  }, [flat]);
  const byId = useMemo(() => new Map(flat.map((b) => [b.node.id, b])), [flat]);
  const treeRef = useRef<HTMLUListElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const tabId = focusId && byId.has(focusId) ? focusId : selected && byId.has(selected) ? selected : flat[0]?.node.id;
  const openNode = openId ? byId.get(openId)?.node : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);
  const hasNodes = flat.length > 0;

  // 初始捲動：只動本框的 scrollLeft／scrollTop（不用 scrollIntoView，避免連帶捲動頁面）；以畫面座標差計算，RTL 亦適用
  useSafeLayoutEffect(() => {
    if (!hasNodes || scrolledRef.current) return;
    scrolledRef.current = true;
    const box = rootRef.current;
    if (initialScroll !== "center" || !box) return;
    const target = selected && byId.has(selected) ? selected : forest[0]?.node.id;
    const card = target ? box.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(target)}"] > .ui-orgchart-card`) : null;
    if (!card) return;
    const b = box.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    if (box.scrollWidth > box.clientWidth) box.scrollLeft += c.left + c.width / 2 - (b.left + box.clientLeft + box.clientWidth / 2);
    if (box.scrollHeight > box.clientHeight) box.scrollTop += c.top + c.height / 2 - (b.top + box.clientTop + box.clientHeight / 2);
  }, [hasNodes]);

  if (flat.length === 0) {
    return (
      <div ref={mergeRefs(ref, rootRef)} className={join("ui-orgchart ui-orgchart--empty", className)} {...rest}>
        {empty ?? <EmptyState>{ui.labels.orgChartEmptyLabel}</EmptyState>}
      </div>
    );
  }

  const itemEl = (id: string) => treeRef.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`) ?? null;
  const focusNode = (id: string | undefined) => {
    if (!id) return;
    setFocusId(id);
    const el = itemEl(id);
    el?.focus({ preventScroll: true });
    el?.querySelector(".ui-orgchart-card")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  const activate = (id: string, el: HTMLElement) => {
    onSelect?.(id);
    if (renderPopover) {
      anchorRef.current = el.querySelector<HTMLElement>(".ui-orgchart-card") ?? el;
      setOpenId(id);
    }
  };
  const closePopover = () => {
    const id = openId;
    setOpenId(null);
    // 錨點是卡片（不可聚焦）；焦點會掉到 body 或仍在浮層內時，還給卡片所在的 treeitem
    const a = document.activeElement;
    if (id && (!a || a === document.body || a.closest(".ui-orgchart-popover, [role='dialog'], dialog"))) itemEl(id)?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent<HTMLLIElement>, b: Built) => {
    if (e.target !== e.currentTarget) return;
    const row = byLevel.get(b.level) ?? [];
    const i = row.indexOf(b.node.id);
    const keys: Record<string, () => string | undefined> = {
      ArrowDown: () => b.kids[0]?.node.id,
      ArrowUp: () => b.parent ?? undefined,
      ArrowLeft: () => row[i - 1],
      ArrowRight: () => row[i + 1],
      Home: () => flat[0]?.node.id,
      End: () => flat[flat.length - 1]?.node.id,
    };
    const go = keys[e.key];
    if (go) {
      e.preventDefault();
      focusNode(go());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activate(b.node.id, e.currentTarget);
    }
  };

  const renderItem = (b: Built, setSize: number, pos: number): ReactNode => {
    const n = b.node;
    const isSelected = selected === n.id;
    const labelId = `${uid}-${n.id}`;
    return (
      <li
        key={n.id}
        role="treeitem"
        data-node-id={n.id}
        aria-level={b.level}
        aria-setsize={setSize}
        aria-posinset={pos}
        aria-selected={isSelected}
        aria-expanded={b.kids.length ? true : undefined}
        aria-haspopup={renderPopover ? "dialog" : undefined}
        aria-labelledby={labelId}
        tabIndex={n.id === tabId ? 0 : -1}
        className="ui-orgchart-item"
        onFocus={(e) => {
          if (e.target === e.currentTarget) setFocusId(n.id);
        }}
        onKeyDown={(e) => onKey(e, b)}
      >
        <div
          className={join("ui-orgchart-card", isSelected && "ui-selected")}
          onClick={(e) => {
            const li = e.currentTarget.parentElement as HTMLElement;
            setFocusId(n.id);
            li.focus({ preventScroll: true });
            activate(n.id, li);
          }}
        >
          {n.icon && <span className="ui-orgchart-icon" aria-hidden="true">{n.icon}</span>}
          <span className="ui-orgchart-text">
            <span className="ui-orgchart-label" id={labelId}>{n.label}</span>
            {n.description != null && <span className="ui-orgchart-desc ui-muted-text">{n.description}</span>}
          </span>
        </div>
        {b.kids.length > 0 && (
          <ul role="group" className="ui-orgchart-group">
            {b.kids.map((k, ki) => renderItem(k, b.kids.length, ki + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div ref={mergeRefs(ref, rootRef)} className={join("ui-orgchart", className)} {...rest}>
      <ul ref={treeRef} role="tree" aria-label={label} className="ui-orgchart-tree">
        {forest.map((b, i) => renderItem(b, forest.length, i + 1))}
      </ul>
      {renderPopover && (
        <Popover
          open={Boolean(openNode)}
          onClose={closePopover}
          anchorRef={anchorRef}
          role="dialog"
          aria-label={openNode?.label}
          sheetOnTouch
          sheetTitle={openNode?.label}
          className="ui-orgchart-popover"
        >
          {openNode ? renderPopover(openNode, closePopover) : null}
        </Popover>
      )}
    </div>
  );
});
