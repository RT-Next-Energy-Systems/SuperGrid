"use client";
import { forwardRef, Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type CSSProperties, type ForwardedRef, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode, type RefObject, type PointerEvent as ReactPointerEvent } from "react";
import { join, mergeRefs, useSlidingIndicator } from "./platform";
import { BellSvg, ChevronRightSvg, type Icon, MenuSvg, type Option, SearchSvg, ToolboxSvg, handleUiNavigate, useShell, useUI } from "./context";
import { BackButton, Badge, Button } from "./primitives";

export type TreeDropPosition = "before" | "inside" | "after";

export interface TreeNode {
  id: string;
  label: string;
  icon?: Icon;
  children?: TreeNode[];
  /** 提供後標籤渲染成連結（可中鍵／右鍵開新分頁）；一般點擊不跳轉，交給 onSelect 處理前端路由 */
  href?: string;
  /** 取代標籤顯示的內容（例：InlineRename 進入改名）；label 仍用於連結與拖曳的無障礙名稱 */
  content?: ReactNode;
  /** 列尾動作（更多選單、新增子頁）：游標移入或焦點在列內才顯示，觸控裝置常駐；點擊不會觸發選取 */
  actions?: ReactNode;
  /** 可被拖曳（需同時提供 Tree 的 onMove）；拖曳不是唯一途徑，請同時在 actions 提供「移到…」 */
  draggable?: boolean;
  /** 可作為「放進去」的目標（變成子項）；預設 true */
  nest?: boolean;
}

export interface TreeProps extends Omit<HTMLAttributes<HTMLUListElement>, "onSelect"> {
  nodes: TreeNode[];
  expanded: string[];
  onExpandedChange: (ids: string[]) => void;
  selected?: string | null;
  onSelect?: (id: string) => void;
  /** 樹的名稱（無障礙，必填） */
  label: string;
  /** 拖曳放開時呼叫：把 id 移到 targetId 的前／裡面／後；已排除放到自己或自己的子孫 */
  onMove?: (id: string, targetId: string, position: TreeDropPosition) => void;
}

/** 樹狀檢視（檔案、分類階層）：↑↓ 移動、→ 展開／進入子層、← 收合／回父層、Enter 選取。層級過深（>4）請改用 Drawer 分層導覽。 */
export const Tree = forwardRef<HTMLUListElement, TreeProps>(function Tree({ nodes, expanded, onExpandedChange, selected, onSelect, label, onMove, className, ...rest }, ref) {
  const rootRef = useRef<HTMLUListElement | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: TreeDropPosition } | null>(null);
  const subtreeIds = (id: string): Set<string> => {
    const out = new Set<string>();
    const find = (list: TreeNode[]): TreeNode | undefined => {
      for (const n of list) {
        if (n.id === id) return n;
        const hit = n.children && find(n.children);
        if (hit) return hit;
      }
    };
    const add = (n: TreeNode) => { out.add(n.id); n.children?.forEach(add); };
    const root = find(nodes);
    if (root) add(root);
    return out;
  };
  const visible: { node: TreeNode; level: number; parent: string | null }[] = [];
  const walk = (list: TreeNode[], level: number, parent: string | null) => {
    for (const n of list) {
      visible.push({ node: n, level, parent });
      if (n.children?.length && expanded.includes(n.id)) walk(n.children, level + 1, n.id);
    }
  };
  walk(nodes, 1, null);
  const tabId = visible.some((v) => v.node.id === focusId) ? focusId : (selected && visible.some((v) => v.node.id === selected) ? selected : visible[0]?.node.id);
  const focusNode = (id: string) => {
    setFocusId(id);
    rootRef.current?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(id)}"]`)?.focus();
  };
  const toggle = (id: string) => onExpandedChange(expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id]);
  return (
    <ul ref={mergeRefs(ref, rootRef)} role="tree" aria-label={label} className={join("ui-tree", className)} {...rest}>
      {visible.map(({ node, level, parent }, idx) => {
        const hasKids = Boolean(node.children?.length);
        const open = expanded.includes(node.id);
        return (
          <li key={node.id} role="none">
            <div
              role="treeitem"
              data-node-id={node.id}
              aria-level={level}
              aria-expanded={hasKids ? open : undefined}
              aria-selected={selected === node.id}
              tabIndex={node.id === tabId ? 0 : -1}
              className={join("ui-treeitem ui-hit-ext", selected === node.id && "ui-nav-active", drag === node.id && "ui-treeitem--dragging")}
              data-drop={drop?.id === node.id ? drop.pos : undefined}
              style={{ paddingLeft: `calc(${level - 1} * 0.75rem + 0.5rem)` }}
              draggable={Boolean(onMove && node.draggable)}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", node.id);
                setDrag(node.id);
              }}
              onDragEnd={() => {
                setDrag(null);
                setDrop(null);
              }}
              onDragOver={(e) => {
                if (!onMove || !drag || drag === node.id || subtreeIds(drag).has(node.id)) return;
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                const pos: TreeDropPosition = node.nest !== false && y > 0.28 && y < 0.72 ? "inside" : y < 0.5 ? "before" : "after";
                e.preventDefault();
                if (drop?.id !== node.id || drop.pos !== pos) setDrop({ id: node.id, pos });
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop((d) => (d?.id === node.id ? null : d));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const from = drag;
                const pos = drop?.id === node.id ? drop.pos : "inside";
                setDrag(null);
                setDrop(null);
                if (from) onMove?.(from, node.id, pos);
              }}
              onFocus={() => setFocusId(node.id)}
              onClick={() => {
                onSelect?.(node.id);
                if (hasKids) toggle(node.id);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return; // 列尾動作鈕自己的按鍵不當成樹導覽
                const go = (i: number) => visible[i] && focusNode(visible[i].node.id);
                if (e.key === "ArrowDown") { e.preventDefault(); go(idx + 1); }
                else if (e.key === "ArrowUp") { e.preventDefault(); go(idx - 1); }
                else if (e.key === "Home") { e.preventDefault(); go(0); }
                else if (e.key === "End") { e.preventDefault(); go(visible.length - 1); }
                else if (e.key === "ArrowRight") { e.preventDefault(); if (hasKids && !open) toggle(node.id); else if (hasKids) go(idx + 1); }
                else if (e.key === "ArrowLeft") { e.preventDefault(); if (hasKids && open) toggle(node.id); else if (parent) focusNode(parent); }
                else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect?.(node.id); if (hasKids) toggle(node.id); }
              }}
            >
              <span className="ui-treeitem-caret" data-open={open} aria-hidden="true">{hasKids ? <ChevronRightSvg /> : null}</span>
              {node.icon}
              {node.content ?? (
                <span className="ui-treeitem-label">
                  {node.href ? (
                    <a
                      href={node.href}
                      tabIndex={-1}
                      draggable={false}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) e.stopPropagation(); // 開新分頁不觸發選取
                        else e.preventDefault();
                      }}
                    >
                      {node.label}
                    </a>
                  ) : (
                    node.label
                  )}
                </span>
              )}
              {node.actions && (
                <span className="ui-treeitem-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  {node.actions}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
});

/* ── Tabs & Segmented ─────────────────────────────────────────────────────── */

/** 分頁（橫向）：支援按鈕分頁與連結分頁（Option.href）、群組標題（Option.group）、滑動指示器、自動捲入可視範圍與溢位淡出。 */
export interface TabsProps<T extends string> extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  items: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** 連結分頁（Option.href）點擊時的回呼，不攔截預設導覽（呼叫 e.preventDefault() 即可接管前端路由） */
  onNavigate?: (value: T, e: MouseEvent<HTMLAnchorElement>) => void;
  /** 與外部 tabpanel 對應的 ID 前綴或產生函式 */
  idPrefix?: string;
  getPanelId?: (value: T) => string;
}

export function findNextEnabledIndex<T extends string>(list: Option<T>[], start: number, step: 1 | -1): number {
  const len = list.length;
  if (len === 0) return -1;
  for (let offset = 1; offset <= len; offset++) {
    const idx = (start + step * offset + len) % len;
    const item = list[idx];
    if (item && !item.disabled) return idx;
  }
  return -1;
}

/** 橫向捲動容器溢位狀態與自動捲入可視範圍（Tabs / Segmented / 麵包屑 / ScrollStrip 共用） */
export function useScrollStrip(
  containerRef: RefObject<HTMLElement | null>,
  activeSelector?: string,
  activeKey?: string | number,
  itemCount = 0,
) {
  const [overflow, setOverflow] = useState<"left" | "right" | "both" | undefined>(undefined);

  const updateOverflow = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    if (left && right) setOverflow("both");
    else if (left) setOverflow("left");
    else if (right) setOverflow("right");
    else setOverflow(undefined);
  }, [containerRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    updateOverflow();
    el.addEventListener("scroll", updateOverflow, { passive: true });
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOverflow);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", updateOverflow);
      ro?.disconnect();
    };
  }, [containerRef, updateOverflow, itemCount]);

  useEffect(() => {
    if (!activeSelector) return;
    const c = containerRef.current;
    const a = c?.querySelector<HTMLElement>(activeSelector);
    if (!c || !a) return;
    // 只捲容器本身；scrollIntoView 會連整頁一起捲，造成進頁面不在最上方
    const cr = c.getBoundingClientRect();
    const ar = a.getBoundingClientRect();
    if (ar.left < cr.left) c.scrollLeft += ar.left - cr.left;
    else if (ar.right > cr.right) c.scrollLeft += ar.right - cr.right;
  }, [containerRef, activeSelector, activeKey]);

  return overflow;
}

export interface ScrollStripProps extends HTMLAttributes<HTMLDivElement> {
  activeSelector?: string;
  activeKey?: string | number;
  itemCount?: number;
  children: ReactNode;
}

/** 橫向捲動條：自動追蹤溢位方向（data-overflow）並將目前項目捲進可視範圍 */
export const ScrollStrip = forwardRef<HTMLDivElement, ScrollStripProps>(function ScrollStrip(
  { activeSelector, activeKey, itemCount = 0, children, className, ...rest },
  ref,
) {
  const innerRef = useRef<HTMLDivElement>(null);
  const overflow = useScrollStrip(innerRef, activeSelector, activeKey, itemCount);
  return (
    <div ref={mergeRefs(ref, innerRef)} data-overflow={overflow} className={join("ui-scrollstrip", className)} {...rest}>
      {children}
    </div>
  );
});

function TabsInner<T extends string>(
  { items, value, onChange, label, onNavigate, idPrefix, getPanelId, className, style, onKeyDown, ...rest }: TabsProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const ui = useUI();
  const autoPrefix = useId();
  const prefix = idPrefix ?? autoPrefix;
  const listRef = useRef<HTMLDivElement>(null);
  const overflow = useScrollStrip(listRef, ".ui-tab.ui-selected", value, items.length);
  const indStyle = useSlidingIndicator(listRef, ".ui-tab.ui-selected", value, items.length);
  const hasLinks = items.some((i) => Boolean(i.href));

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || items.length === 0) return;
    const currentIdx = items.findIndex((i) => i.value === value);
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = findNextEnabledIndex(items, currentIdx < 0 ? -1 : currentIdx, 1);
    else if (e.key === "ArrowLeft") nextIdx = findNextEnabledIndex(items, currentIdx < 0 ? 0 : currentIdx, -1);
    else if (e.key === "Home") nextIdx = items.findIndex((i) => !i.disabled);
    else if (e.key === "End") {
      for (let i = items.length - 1; i >= 0; i--) {
        if (!items[i]?.disabled) {
          nextIdx = i;
          break;
        }
      }
    }
    if (nextIdx >= 0) {
      const next = items[nextIdx];
      if (!next) return;
      e.preventDefault();
      if (!next.href) onChange(next.value);
      const tabEls = listRef.current?.querySelectorAll<HTMLElement>(".ui-tab");
      tabEls?.[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={mergeRefs(ref, listRef)}
      role={hasLinks ? "navigation" : "tablist"}
      aria-label={label}
      data-overflow={overflow}
      className={join("ui-tabs", indStyle && "ui-tabs--animated", className)}
      style={{ ...indStyle, ...style }}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {indStyle && <span className="ui-indicator" aria-hidden="true" />}
      {items.map((i, idx) => {
        const selected = i.value === value;
        const prevGroup = idx > 0 ? items[idx - 1]?.group : undefined;
        const showGroup = Boolean(i.group && i.group !== prevGroup);
        const panelId = getPanelId ? getPanelId(i.value) : `${prefix}-panel-${i.value}`;

        const control = i.href ? (
          <a
            id={`${prefix}-tab-${i.value}`}
            href={i.disabled ? undefined : i.href}
            aria-current={selected ? "page" : undefined}
            aria-disabled={i.disabled ? "true" : undefined}
            tabIndex={i.disabled ? -1 : selected ? 0 : -1}
            className={join("ui-tab ui-hit-ext", selected && "ui-selected")}
            onClick={(e) => {
              if (i.disabled) {
                e.preventDefault();
                return;
              }
              onNavigate?.(i.value, e);
              handleUiNavigate(ui, e, i.href);
              onChange(i.value);
            }}
          >
            {i.icon}
            {i.label}
          </a>
        ) : (
          <button
            id={`${prefix}-tab-${i.value}`}
            type="button"
            role="tab"
            disabled={i.disabled}
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            className={join("ui-tab ui-hit-ext", selected && "ui-selected")}
            onClick={() => !i.disabled && onChange(i.value)}
          >
            {i.icon}
            {i.label}
          </button>
        );

        return (
          <Fragment key={i.value}>
            {showGroup && idx > 0 && <span className="ui-tabs-group-sep" aria-hidden="true" />}
            {showGroup && (
              <span className="ui-tabs-group-label" aria-hidden="true">
                {i.group}
              </span>
            )}
            {control}
          </Fragment>
        );
      })}
    </div>
  );
}

export const Tabs = forwardRef(TabsInner) as <T extends string>(
  props: TabsProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;

/** 切換器（橫向）：同組互斥、一定有一個選中；灰底軌道，支援滑動指示器、danger 語意、disabled 與鍵盤導覽。 */
export interface SegmentedProps<T extends string> extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  options: Option<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}

function SegmentedInner<T extends string>(
  { options, value, onChange, label, className, style, onKeyDown, ...rest }: SegmentedProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const groupRef = useRef<HTMLDivElement>(null);
  const overflow = useScrollStrip(groupRef, '[role="radio"][aria-checked="true"]', value, options.length);
  const indStyle = useSlidingIndicator(groupRef, '[role="radio"][aria-checked="true"]', value, options.length);
  const activeOpt = options.find((o) => o.value === value);
  const activeDanger = activeOpt?.tone === "danger";

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || options.length === 0) return;
    const currentIdx = options.findIndex((o) => o.value === value);
    let nextIdx = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = findNextEnabledIndex(options, currentIdx < 0 ? -1 : currentIdx, 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = findNextEnabledIndex(options, currentIdx < 0 ? 0 : currentIdx, -1);
    } else if (e.key === "Home") {
      nextIdx = options.findIndex((o) => !o.disabled);
    } else if (e.key === "End") {
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i]?.disabled) {
          nextIdx = i;
          break;
        }
      }
    }
    if (nextIdx >= 0) {
      const next = options[nextIdx];
      if (!next) return;
      e.preventDefault();
      onChange(next.value);
      const btns = groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
      btns?.[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={mergeRefs(ref, groupRef)}
      role="radiogroup"
      aria-label={label}
      data-overflow={overflow}
      className={join("ui-segmented", indStyle && "ui-segmented--animated", className)}
      style={{ ...indStyle, ...style }}
      onKeyDown={handleKeyDown}
      {...rest}
    >
      {indStyle && <span className={join("ui-indicator", activeDanger && "ui-indicator--danger")} aria-hidden="true" />}
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            disabled={o.disabled}
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={join(
              "ui-segment ui-hit-ext",
              o.tone === "danger" && "ui-segment--danger",
              checked && "ui-selected",
            )}
            onClick={() => !o.disabled && onChange(o.value)}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const Segmented = forwardRef(SegmentedInner) as <T extends string>(
  props: SegmentedProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;

/* ── Navigation & Display ─────────────────────────────────────────────────── */

export interface SideNavItem {
  href: string;
  label: string;
  icon?: Icon;
  /** 未讀數：>0 顯示數字徽章（窄軌為小圓點） */
  badge?: number;
  /** 可展開的子項（例：專案清單）；窄軌不顯示 */
  children?: { href: string; label: string }[];
}

export interface SideNavProps extends HTMLAttributes<HTMLElement> {
  groups: { title: string; items: SideNavItem[] }[];
  current: string;
  label: string;
  /** 窄軌：只留圖示（文字轉為 title 與螢幕閱讀器文字），群組標題與子項隱藏 */
  rail?: boolean;
  /** 點擊目前已在的項目時觸發（例：側欄 rail 切換展開／收合） */
  onRepeat?: () => void;
  /** 平面模式：不展開子項，只列頂層頁面；子頁啟用時其上層項目亮起（桌面側欄用） */
  flat?: boolean;
}

/** 分組導覽（縱向）：選中與左側導覽相同（往右緣漸層 + 右緣實線）。群組標題不可點；支援徽章、可展開子項與窄軌。 */
export const SideNav = forwardRef<HTMLElement, SideNavProps>(function SideNav({ groups, current, label, rail = false, flat = false, onRepeat, className, ...rest }, ref) {
  const ui = useUI();
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(groups.flatMap((g) => g.items).filter((i) => i.children?.some((c) => c.href === current)).map((i) => i.href)),
  );
  const toggle = (href: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(href)) next.add(href);
      return next;
    });
  return (
    <nav ref={ref} aria-label={label} className={join("ui-sidenav", className)} {...rest}>
      {groups
        .filter((g) => g.items.length > 0)
        .map((g, gi) => {
          const groupId = g.title ? `ui-sidenav-${gi}-${g.title}` : undefined;
          return (
            <div key={g.title || gi} role={groupId ? "group" : undefined} aria-labelledby={!rail ? groupId : undefined} className="ui-sidenav-group">
              {!rail && g.title && (
                <div id={groupId} className="ui-sidenav-title">
                  {g.title}
                </div>
              )}
              {g.items.map((i) => {
                const cur = i.href === current;
                const childActive = Boolean(i.children?.some((c) => c.href === current));
                const kids = !rail && !flat && i.children?.length ? i.children : null;
                const isOpen = Boolean(kids) && open.has(i.href);
                const link = (
                  <a
                    href={i.href}
                    aria-current={cur ? "page" : undefined}
                    title={rail ? i.label : undefined}
                    onClick={(e) => {
                      if (cur || childActive) onRepeat?.();
                      handleUiNavigate(ui, e, i.href);
                    }}
                    className={join("ui-navitem", rail && "ui-navitem--rail", !kids && (cur || ((rail || flat) && childActive)) && "ui-nav-active")}
                  >
                    {i.icon}
                    {rail ? <span className="ui-sr-only">{i.label}</span> : <span className="ui-navitem-label">{i.label}</span>}
                    {i.badge && i.badge > 0 ? (
                      rail ? (
                        <>
                          <span className="ui-navitem-dot" aria-hidden="true" />
                          <span className="ui-sr-only">{i.badge}</span>
                        </>
                      ) : (
                        <span className="ui-navitem-badge">{i.badge > 99 ? "99+" : i.badge}</span>
                      )
                    ) : null}
                  </a>
                );
                if (!kids) return <Fragment key={i.href}>{link}</Fragment>;
                return (
                  <Fragment key={i.href}>
                    <div className={join("ui-navgroup", cur && "ui-nav-active")}>
                      {link}
                      <Button
                        variant="ghost"
                        size="s"
                        className="ui-navgroup-toggle ui-shell-side-icon"
                        icon={<span className="ui-navgroup-caret" data-open={isOpen}><ChevronRightSvg /></span>}
                        label={`${isOpen ? ui.labels.collapseGroupLabel : ui.labels.expandGroupLabel} ${i.label}`}
                        aria-expanded={isOpen}
                        onClick={() => toggle(i.href)}
                      />
                    </div>
                    <div className="ui-navgroup-reveal" data-open={isOpen}>
                      <div>
                        <ul className="ui-navgroup-list">
                          {kids.map((c) => (
                            <li key={c.href}>
                              <a
                                href={c.href}
                                aria-current={c.href === current ? "page" : undefined}
                                onClick={(e) => {
                                  if (c.href === current) onRepeat?.();
                                  handleUiNavigate(ui, e, c.href);
                                }}
                                className={join("ui-navitem ui-navitem--child", c.href === current && "ui-nav-active")}
                              >
                                <span className="ui-navitem-label">{c.label}</span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Fragment>
                );
              })}
            </div>
          );
        })}
    </nav>
  );
});

export interface BottomNavProps extends HTMLAttributes<HTMLElement> {
  /** 有 href 渲染成連結；沒有 href 渲染成按鈕（例：開啟工具箱），以 onClick 處理 */
  items: (Option<string> & { icon: Icon; onClick?: () => void; badge?: number })[];
  current: string;
  label: string;
  docked?: boolean;
  /** 平板橫式：每格都顯示文字標籤；預設 false（只有選中格展開並顯示文字） */
  allLabels?: boolean;
}

const SWIPE_THRESHOLD = 10;

/**
 * 手機與平板的底部分頁膠囊（橫向）：完全對齊 SuperGrid 樣式——圖示 24px、選中項展開顯示文字（平板橫式全顯示）、
 * 滑動底色藥丸指示器（180ms），橫向滑動時藥丸 1:1 跟著手指、放開才切換。
 */
export const BottomNav = forwardRef<HTMLElement, BottomNavProps>(function BottomNav(
  { items, current, label, docked = false, allLabels = false, className, ...rest },
  ref,
) {
  const ui = useUI();
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [dragX, setDragX] = useState<number | null>(null);
  const [box, setBox] = useState<{ animate: boolean; x: number; y: number; w: number; h: number } | null>(null);
  const measured = useRef(false);
  const settling = useRef(false);
  const swipe = useRef<{ id: number; x: number; rects: { l: number; r: number }[]; moved: boolean; idx: number | null } | null>(null);
  const swallow = useRef(false);

  const dragging = dragX !== null;
  if (dragging) settling.current = true;
  useLayoutEffect(() => {
    if (dragging || !settling.current) return;
    const id = setTimeout(() => (settling.current = false), 300);
    return () => clearTimeout(id);
  }, [dragging]);

  useLayoutEffect(() => {
    if (!listEl) return;
    const measure = (select: boolean) => {
      const a = listEl.querySelector<HTMLElement>('[data-active="true"]');
      if (!a || a.offsetWidth === 0) return;
      const next = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight, animate: select && measured.current };
      measured.current = true;
      setBox((p) => (p && p.x === next.x && p.y === next.y && p.w === next.w && p.h === next.h && (p.animate === next.animate || !next.animate) ? p : next));
    };
    measure(true);
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(listEl);
    listEl.querySelectorAll("[data-active]").forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [listEl, current, allLabels, items.length]);

  const end = () => {
    swipe.current = null;
    setDrag(null);
    setDragX(null);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rects = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => {
      const b = el.getBoundingClientRect();
      return { l: b.left, r: b.right };
    });
    swipe.current = { id: e.pointerId, x: e.clientX, rects, moved: false, idx: null };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    if (!s.moved) {
      if (Math.abs(e.clientX - s.x) < SWIPE_THRESHOLD) return;
      s.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDragX(e.clientX);
    const hit = s.rects.findIndex((c) => e.clientX >= c.l && e.clientX < c.r);
    const idx = hit >= 0 ? hit : e.clientX < (s.rects[0]?.l ?? 0) ? 0 : s.rects.length - 1;
    if (idx !== s.idx) {
      s.idx = idx;
      setDrag(idx);
      if (idx !== null) navigator.vibrate?.(6);
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    const idx = s.idx;
    const moved = s.moved;
    end();
    if (!moved) return;
    if (idx !== null) {
      const tabs = listEl?.querySelectorAll<HTMLElement>("[data-tab]");
      tabs?.[idx]?.click();
    }
    // 滑動結束後瀏覽器仍可能補一個 click；吃掉避免重複切換
    swallow.current = true;
    setTimeout(() => (swallow.current = false), 0);
  };

  let dragBox: { x: number; w: number } | null = null;
  if (dragging && listEl && box) {
    const r = listEl.getBoundingClientRect();
    const w = 48;
    dragBox = { w, x: Math.min(Math.max(dragX - r.left - listEl.clientLeft - w / 2, 0), Math.max(0, listEl.clientWidth - w)) };
  }
  const settle = Boolean(box?.animate || settling.current);

  return (
    <nav ref={ref} aria-label={label} className={join(docked && "ui-bottomnav-dock", className)} {...rest}>
      <div
        ref={setListEl}
        className={join("ui-bottomnav", box && "ui-bottomnav--animated", allLabels && "ui-bottomnav--all-labels")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (swallow.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {box && (
          <span
            aria-hidden="true"
            data-dragging={dragBox ? "true" : undefined}
            data-settle={!dragBox && settle ? "true" : undefined}
            className="ui-bottomnav-indicator"
            style={{
              width: dragBox ? dragBox.w : box.w,
              height: box.h,
              transform: `translate(${dragBox ? dragBox.x : box.x}px, ${box.y}px)`,
            }}
          />
        )}
        {items.map((i, n) => {
          const real = i.value === current;
          const on = drag === null ? real : drag === n;
          const name = typeof i.label === "string" ? i.label : i.value;
          const content = (
            <>
              <span className="ui-bottomnav-icon">
                {i.icon}
                {i.badge && i.badge > 0 ? <span className="ui-navitem-dot" aria-hidden="true" /> : null}
              </span>
              <span className={real || allLabels ? "ui-bottomnav-label" : "ui-sr-only"}>{i.label}</span>
              {i.badge && i.badge > 0 ? <span className="ui-sr-only">{i.badge}</span> : null}
            </>
          );
          const cls = join("ui-bottomnav-item", on && "ui-selected");
          return i.href ? (
            <a
              key={i.value}
              href={i.href}
              draggable={false}
              data-tab=""
              data-active={real}
              aria-label={name}
              aria-current={real ? "page" : undefined}
              className={cls}
              onClick={(e) => {
                i.onClick?.();
                handleUiNavigate(ui, e, i.href);
              }}
            >
              {content}
            </a>
          ) : (
            <button key={i.value} type="button" data-tab="" data-active={real} aria-label={name} aria-haspopup="dialog" className={cls} onClick={i.onClick}>
              {content}
            </button>
          );
        })}
      </div>
    </nav>
  );
});

export interface ToolTilesProps extends HTMLAttributes<HTMLDivElement> {
  /** 指定固定欄數；未指定時維持 auto-fill 自適應欄數 */
  columns?: number;
  children: ReactNode;
}

/** 工具箱方格容器：預設 auto-fill，可傳 columns 固定欄數。 */
export const ToolTiles = forwardRef<HTMLDivElement, ToolTilesProps>(function ToolTiles(
  { columns, children, className, style, ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={join("ui-tiles", columns !== undefined && "ui-tiles--fixed", className)}
      style={columns !== undefined ? ({ "--ui-tiles-cols": columns, ...style } as CSSProperties) : style}
      {...rest}
    >
      {children}
    </div>
  );
});

function formatTileBadge(badge: number | string | undefined): string | null {
  if (badge === undefined || badge === "") return null;
  if (typeof badge === "number") {
    if (badge <= 0) return null;
    return badge >= 99 ? "99+" : String(badge);
  }
  return badge;
}

export interface ToolTileProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "onClick"> {
  icon: Icon;
  label: string;
  href?: string;
  active: boolean;
  /** 右上角提示數字或文字（數字 >= 99 自動顯示 99+） */
  badge?: number | string;
  /** 提供給螢幕閱讀器的 badge 說明（sr-only） */
  badgeLabel?: string;
  /** 設為 "button" 時渲染成動作按鈕（亦可直接使用 ToolTileButton） */
  as?: "a" | "button";
  onClick?: (e: MouseEvent<HTMLElement>) => void;
}

/** 工具箱方格：圖示 22px＋文字，支援右上角 badge 與 as="button" 非連結動作格。 */
export const ToolTile = forwardRef<HTMLElement, ToolTileProps>(function ToolTile(
  { icon, label, href, active, badge, badgeLabel, as = "a", className, onClick, ...rest },
  ref,
) {
  const ui = useUI();
  const badgeText = formatTileBadge(badge);
  const content = (
    <>
      {icon}
      <span>{label}</span>
      {badgeText && (
        <span className="ui-tile-badge">
          <span aria-hidden="true">{badgeText}</span>
          {badgeLabel && <span className="ui-sr-only">{badgeLabel}</span>}
        </span>
      )}
    </>
  );

  if (as === "button") {
    return (
      <button
        ref={ref as ForwardedRef<HTMLButtonElement>}
        type="button"
        aria-pressed={active || undefined}
        className={join("ui-tile", active && "ui-selected", className)}
        onClick={onClick}
        {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}
      >
        {content}
      </button>
    );
  }

  return (
    <a
      ref={ref as ForwardedRef<HTMLAnchorElement>}
      href={href ?? "#"}
      aria-current={active ? "page" : undefined}
      className={join("ui-tile", active && "ui-selected", className)}
      onClick={(e) => {
        onClick?.(e);
        if (href) handleUiNavigate(ui, e, href);
      }}
      {...rest}
    >
      {content}
    </a>
  );
});

export interface ToolTileButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: Icon;
  label: string;
  active?: boolean;
  badge?: number | string;
  badgeLabel?: string;
}

/** 工具箱動作方格按鈕（非連結版 ToolTile）。 */
export const ToolTileButton = forwardRef<HTMLButtonElement, ToolTileButtonProps>(function ToolTileButton(
  { icon, label, active = false, badge, badgeLabel, className, type = "button", ...rest },
  ref,
) {
  const badgeText = formatTileBadge(badge);
  return (
    <button
      ref={ref}
      type={type}
      aria-pressed={active || undefined}
      className={join("ui-tile", active && "ui-selected", className)}
      {...rest}
    >
      {icon}
      <span>{label}</span>
      {badgeText && (
        <span className="ui-tile-badge">
          <span aria-hidden="true">{badgeText}</span>
          {badgeLabel && <span className="ui-sr-only">{badgeLabel}</span>}
        </span>
      )}
    </button>
  );
});

export interface PageBarProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
  breadcrumbLabel?: string;
  onBack?: () => void;
  backLabel?: string;
  backIcon?: Icon;
  search?: ReactNode;
  filters?: ReactNode;
  /** 第二層黏頂工具列（緊接主頂列下方，共享黏頂定位） */
  subbar?: ReactNode;
  /** 頁面自行渲染 PageBar 時（AppShell 未傳 title），自動附帶外殼動作鈕（桌面工具箱／未讀通知／手機完整模式抽屜與指令面板） */
  shellActions?: boolean;
  children?: ReactNode;
}

/**
 * 頂列（patterns.md 第 2 節）：
 * 左側依序為「標題／麵包屑 → 搜尋 → 篩選／檢視切換」，右側 children 為「次要動作 → 最右唯一 Primary 動作」。
 * 同時提供 breadcrumbs 與 onBack 時，窄螢幕會自動將麵包屑摺疊為「返回上一層」按鈕；傳入 subbar 可於下方附掛第二層黏頂工具列。
 */
export const PageBar = forwardRef<HTMLElement, PageBarProps>(function PageBar(
  {
    title,
    breadcrumbs,
    breadcrumbLabel = "麵包屑",
    onBack,
    backLabel,
    backIcon,
    search,
    filters,
    subbar,
    shellActions = false,
    children,
    className,
    ...rest
  },
  ref,
) {
  const ui = useUI();
  const shell = useShell();
  const hasBreadcrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);
  const bcRef = useRef<HTMLElement>(null);
  const bcOverflow = useScrollStrip(bcRef, ".ui-breadcrumb-item:last-of-type", breadcrumbs?.length ?? 0, breadcrumbs?.length ?? 0);
  const extraShellActions = shellActions && shell ? (
    <>
      {!shell.sideLayout && shell.mobileHeader === "full" && (
        <Button variant="ghost" size="s" icon={<MenuSvg />} label={ui.labels.sidebarLabel} onClick={shell.openDrawer} />
      )}
      {!shell.sideLayout && shell.mobileHeader === "full" && shell.openCommand && (
        <Button variant="ghost" size="s" className="ui-shell-cmd" icon={ui.icons.search ?? <SearchSvg />} label={ui.labels.commandLabel} onClick={shell.openCommand} />
      )}
      {shell.onUnread && (shell.sideLayout || shell.mobileHeader === "full") && (
        <span className="ui-shell-bell">
          <Button
            variant="ghost"
            size="s"
            icon={<BellSvg />}
            label={shell.unread > 0 ? `${ui.labels.unreadLabel} ${shell.unread}` : ui.labels.unreadLabel}
            onClick={shell.onUnread}
          />
          {shell.unread > 0 && <Badge tone="danger" aria-hidden="true">{shell.unread > 99 ? "99+" : shell.unread}</Badge>}
        </span>
      )}
      {shell.sideLayout && (
        <Button variant="ghost" size="s" icon={<ToolboxSvg />} label={ui.labels.toolboxLabel} onClick={shell.openTools} />
      )}
    </>
  ) : null;
  const mainRow = (
    <>
      <div className="ui-pagebar-left">
        {onBack && (
          <BackButton icon={backIcon} label={backLabel} className="ui-pagebar-back" onClick={onBack} />
        )}
        {hasBreadcrumbs && breadcrumbs && (
          <nav ref={bcRef} aria-label={breadcrumbLabel} data-overflow={bcOverflow} className="ui-breadcrumbs">
            {breadcrumbs.map((b, idx) => (
              <span key={`${b.href ?? ""}-${b.label}-${idx}`} className="ui-breadcrumb-item">
                {idx > 0 && <span aria-hidden="true">/</span>}
                {b.href ? (
                  <a href={b.href} className="ui-hit-ext" onClick={(e) => handleUiNavigate(ui, e, b.href)}>
                    {b.label}
                  </a>
                ) : (
                  <span>{b.label}</span>
                )}
              </span>
            ))}
            <span aria-hidden="true">/</span>
          </nav>
        )}
        <h1 className="ui-pagebar-title">{title}</h1>
        {search}
        {filters}
      </div>
      {(extraShellActions || children) && (
        <div className="ui-pagebar-actions">
          {extraShellActions}
          {children}
        </div>
      )}
    </>
  );
  return (
    <header
      ref={ref}
      className={join("ui-pagebar", hasBreadcrumbs && onBack && "ui-pagebar--has-back", Boolean(subbar) && "ui-pagebar--with-subbar", className)}
      {...rest}
    >
      {subbar ? (
        <>
          <div className="ui-pagebar-main">{mainRow}</div>
          <div className="ui-pagebar-sub">{subbar}</div>
        </>
      ) : (
        mainRow
      )}
    </header>
  );
});

export interface PagerLabels {
  prev?: string;
  next?: string;
  page?: (page: number, totalPages: number) => string;
  range?: (start: number, end: number, total: number) => string;
}

export interface PagerProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  getHref?: (page: number) => string;
  onNavigate?: (page: number, e: MouseEvent<HTMLAnchorElement>) => void;
  total?: number;
  pageSize?: number;
  hideWhenSingle?: boolean;
  labels?: PagerLabels;
}

/** 分頁器：支援按鈕版與連結版（getHref），並可顯示筆數範圍（total / pageSize）或單頁隱藏（hideWhenSingle）。 */
export const Pager = forwardRef<HTMLDivElement, PagerProps>(function Pager(
  { page, totalPages, onChange, getHref, onNavigate, total, pageSize, hideWhenSingle = false, labels, className, ...rest },
  ref,
) {
  const ui = useUI();
  if (hideWhenSingle && totalPages <= 1) return null;

  const prevDisabled = page <= 1;
  const nextDisabled = page >= totalPages;
  const prevText = labels?.prev ?? "上一頁";
  const nextText = labels?.next ?? "下一頁";

  let summaryText: string;
  if (total !== undefined && pageSize !== undefined && total > 0) {
    const start = Math.min(total, (page - 1) * pageSize + 1);
    const end = Math.min(total, page * pageSize);
    summaryText = labels?.range ? labels.range(start, end, total) : `第 ${start}–${end} 筆，共 ${total} 筆`;
  } else {
    summaryText = labels?.page ? labels.page(page, totalPages) : `第 ${page} / ${totalPages} 頁`;
  }

  const renderLink = (targetPage: number, disabled: boolean, text: string) => {
    const targetHref = disabled ? undefined : getHref?.(targetPage);
    return (
      <a
        href={targetHref}
        aria-disabled={disabled ? "true" : undefined}
        tabIndex={disabled ? -1 : undefined}
        className="ui-btn ui-btn--secondary ui-btn--s ui-hit-ext"
        onClick={(e) => {
          if (disabled) {
            e.preventDefault();
            return;
          }
          onNavigate?.(targetPage, e);
          handleUiNavigate(ui, e, targetHref);
          if (!e.defaultPrevented) {
            onChange(targetPage);
          }
        }}
      >
        {text}
      </a>
    );
  };

  return (
    <div ref={ref} className={join("ui-pager", className)} {...rest}>
      <span className="ui-muted-text">{summaryText}</span>
      <div className="ui-pager-actions">
        {getHref ? (
          <>
            {renderLink(page - 1, prevDisabled, prevText)}
            {renderLink(page + 1, nextDisabled, nextText)}
          </>
        ) : (
          <>
            <Button size="s" disabled={prevDisabled} onClick={() => onChange(page - 1)}>
              {prevText}
            </Button>
            <Button size="s" disabled={nextDisabled} onClick={() => onChange(page + 1)}>
              {nextText}
            </Button>
          </>
        )}
      </div>
    </div>
  );
});
