// 角色組織圖（#101、AUTH-10）：由上往下自動排版，角色之間以連接線表示上下關係。
// 排版用 d3-hierarchy（ISC，https://github.com/d3/d3-hierarchy）的 tree 佈局，只算座標；卡片與線用 SuperGrid 的 token 畫。
// 圖本身不能編輯：關係在左側「上級角色」設定，這裡跟著重畫；點卡片看成員，或跳到左側編輯。
// KIT-GAP: SG-ROLE-TREE（kit 沒有樹狀組織圖元件；卡片位置與連接線是資料算出的幾何值，同 SG-DYNAMIC）
import { stratify, tree } from "d3-hierarchy";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { EmptyState } from "../../components/app/StateView";
import { button } from "../../components/app/styles";
import { t } from "../../i18n";

export interface TreeRole {
  id: string;
  name: string;
  level: number;
  parentId: string | null;
  memberCount: number;
}

export interface TreeMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  isActive: boolean;
  roleIds: string[];
}

const CARD_W = 144;
const CARD_H = 64;
const GAP_X = 16;
const GAP_Y = 48;
const ROOT = "__root__";

interface Placed {
  role: TreeRole;
  x: number;
  y: number;
}

/** 純函式：算出每張卡片的左上角座標與連接線（父卡底部中央 → 子卡頂部中央的折線）。 */
export function layoutRoles(roles: TreeRole[]) {
  if (roles.length === 0) return { cards: [] as Placed[], links: [] as string[], width: 0, height: 0 };
  const ids = new Set(roles.map((r) => r.id));
  // 上級不存在（或資料有環被擋下前的殘留）就當頂層；多個頂層掛在一個看不見的根底下。
  const rows = [{ id: ROOT, parentId: null as string | null, role: null as TreeRole | null }, ...roles.map((r) => ({ id: r.id, parentId: r.parentId && ids.has(r.parentId) && r.parentId !== r.id ? r.parentId : ROOT, role: r }))];
  let root;
  try {
    root = stratify<(typeof rows)[number]>()
      .id((d) => d.id)
      .parentId((d) => d.parentId)(rows);
  } catch {
    // 有環時 stratify 會丟錯：全部攤成頂層，至少畫得出來。
    root = stratify<(typeof rows)[number]>()
      .id((d) => d.id)
      .parentId((d) => (d.id === ROOT ? null : ROOT))(rows);
  }
  root.sort((a, b) => (b.data.role?.level ?? 0) - (a.data.role?.level ?? 0) || (a.data.role?.name ?? "").localeCompare(b.data.role?.name ?? ""));
  const laid = tree<(typeof rows)[number]>()
    .nodeSize([CARD_W + GAP_X, CARD_H + GAP_Y])
    // d3 預設不同上級的卡片隔兩格；這裡只多留一點，圖才不會無謂地變寬。
    .separation((a, b) => (a.parent === b.parent ? 1 : 1.25))(root);
  const nodes = laid.descendants().filter((n) => n.data.role);
  const minX = Math.min(...nodes.map((n) => n.x));
  const top = CARD_H + GAP_Y; // 看不見的根佔掉的第一層
  const pos = (n: (typeof nodes)[number]) => ({ x: n.x - minX, y: n.y - top });
  const cards = nodes.map((n) => ({ role: n.data.role!, ...pos(n) }));
  const links = laid
    .links()
    .filter((l) => l.source.data.role && l.target.data.role)
    .map((l) => {
      const s = pos(l.source as (typeof nodes)[number]);
      const d = pos(l.target as (typeof nodes)[number]);
      const sx = s.x + CARD_W / 2;
      const sy = s.y + CARD_H;
      const dx = d.x + CARD_W / 2;
      const dy = d.y;
      const mid = sy + GAP_Y / 2;
      return `M${sx},${sy} V${mid} H${dx} V${dy}`;
    });
  return {
    cards,
    links,
    width: Math.max(...cards.map((c) => c.x)) + CARD_W,
    height: Math.max(...cards.map((c) => c.y)) + CARD_H,
  };
}

export function RoleTree({ roles, members, selectedId, onEdit }: { roles: TreeRole[]; members: TreeMember[]; selectedId: string | null; onEdit: (roleId: string) => void }) {
  const layout = useMemo(() => layoutRoles(roles), [roles]);
  const [open, setOpen] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const openRole = open ? roles.find((r) => r.id === open.id) : undefined;
  const roleMembers = open ? members.filter((m) => m.roleIds.includes(open.id)) : [];
  // 圖比容器寬時，一開始把水平捲動置中（最上層通常在中間），而不是停在最左邊。
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [layout.width]);

  if (roles.length === 0) return <EmptyState>{t("role.tree.empty")}</EmptyState>;

  return (
    <div ref={scroller} className="overflow-auto rounded-card border border-border bg-card p-4">
      <div role="tree" aria-label={t("role.tree")} className="relative mx-auto" style={{ /* KIT-GAP: SG-DYNAMIC */ width: layout.width, height: layout.height }}>
        <svg aria-hidden className="pointer-events-none absolute inset-0 overflow-visible" width={layout.width} height={layout.height}>
          {layout.links.map((d) => (
            <path key={d} d={d} fill="none" strokeWidth={1.5} className="stroke-border" />
          ))}
        </svg>
        {layout.cards.map(({ role, x, y }) => {
          const selected = selectedId === role.id;
          return (
            <button
              key={role.id}
              type="button"
              role="treeitem"
              aria-selected={selected}
              aria-haspopup="dialog"
              aria-expanded={open?.id === role.id}
              onClick={(e) => setOpen({ id: role.id, anchor: e.currentTarget })}
              style={{ /* KIT-GAP: SG-DYNAMIC */ left: x, top: y, width: CARD_W, height: CARD_H }}
              className={`absolute flex flex-col items-start justify-center gap-0.5 rounded-card border px-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                selected ? "on-selected border-transparent bg-selected text-selected-foreground" : "border-border bg-container hover:bg-accent"
              }`}
            >
              <span className="w-full truncate text-sm font-medium">{role.name}</span>
              <span className={`text-xs tabular-nums ${selected ? "" : "text-muted-foreground"}`}>
                {t("role.level")} {role.level}・{t("role.memberCount", { count: role.memberCount })}
              </span>
            </button>
          );
        })}
      </div>
      <Popover anchor={open?.anchor ?? null} open={Boolean(open)} onClose={() => setOpen(null)} width={280} label={t("role.tree.members", { name: openRole?.name ?? "" })}>
        <div className="flex flex-col gap-1 p-1">
          <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{t("role.tree.members", { name: openRole?.name ?? "" })}</p>
          {roleMembers.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-muted-foreground">{t("role.tree.noMembers")}</p>
          ) : (
            <ul className="flex max-h-64 flex-col overflow-y-auto overflow-x-hidden">
              {roleMembers.map((m) => (
                <li key={m.id} className="flex min-h-9 min-w-0 items-center gap-2 px-2">
                  <Avatar name={m.name} src={m.avatarUrl} />
                  <span className={`min-w-0 flex-1 truncate text-sm ${m.isActive ? "" : "text-muted-foreground line-through"}`}>{m.name}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1 border-t border-border pt-1">
            <button
              type="button"
              className={`${button.sm.ghost} w-full justify-start`}
              onClick={() => {
                if (open) onEdit(open.id);
                setOpen(null);
              }}
            >
              <G.edit size={14} aria-hidden />
              {t("role.tree.edit")}
            </button>
          </div>
        </div>
      </Popover>
    </div>
  );
}
