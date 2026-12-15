// 角色組織圖（#101、AUTH-10）：用 kit 的 OrgChart（v1.9.0，patterns.md §7「組織圖標準寫法」）由上往下自動排列、畫連接線。
// 圖本身不能編輯：關係在旁邊的「上級角色」設定，這裡跟著重畫；點卡片看成員，或跳到角色清單編輯。
import { OrgChart, type OrgChartNode } from "@kit/UI";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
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

/** 純函式：角色 → OrgChart 節點。同一層由權重高到低、再依名稱排（OrgChart 以清單順序當左右順序）。 */
export function roleNodes(roles: TreeRole[]): OrgChartNode[] {
  return [...roles]
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))
    .map((r) => ({
      id: r.id,
      label: r.name,
      parentId: r.parentId,
      description: `${t("role.level")} ${r.level}・${t("role.memberCount", { count: r.memberCount })}`,
    }));
}

export function RoleTree({ roles, members, selectedId, onEdit }: { roles: TreeRole[]; members: TreeMember[]; selectedId: string | null; onEdit: (roleId: string) => void }) {
  const nodes = useMemo(() => roleNodes(roles), [roles]);
  // 圖比框寬時 OrgChart 從最左邊開始，最上層（置中）會被切到右邊；一開始把第一張卡片捲到框的中間。
  // KIT-GAP: SG-ORGCHART-CENTER（OrgChart 沒有初始捲動位置，已請 UI Team 補）
  const chart = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = chart.current;
    const card = el?.querySelector(".ui-orgchart-card");
    if (!el || !card || el.scrollWidth <= el.clientWidth) return;
    const box = el.getBoundingClientRect();
    const r = card.getBoundingClientRect();
    el.scrollLeft += r.left + r.width / 2 - (box.left + box.width / 2);
  }, [nodes]);
  return (
    <OrgChart
      ref={chart}
      label={t("role.tree")}
      nodes={nodes}
      selected={selectedId}
      empty={<EmptyState>{t("role.tree.empty")}</EmptyState>}
      className="rounded-card border border-border bg-card"
      renderPopover={(node, close) => {
        const roleMembers = members.filter((m) => m.roleIds.includes(node.id));
        return (
          <div className="flex w-full flex-col gap-1 p-1 sm:w-64">
            {roleMembers.length === 0 ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">{t("role.tree.noMembers")}</p>
            ) : (
              <ul aria-label={t("role.tree.members", { name: node.label })} className="flex max-h-64 flex-col overflow-y-auto overflow-x-hidden">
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
                  close();
                  onEdit(node.id);
                }}
              >
                <G.edit size={14} aria-hidden />
                {t("role.tree.edit")}
              </button>
            </div>
          </div>
        );
      }}
    />
  );
}
