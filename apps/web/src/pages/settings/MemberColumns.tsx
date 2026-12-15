// 成員表的「欄位」設定（#49、#101）：每欄可顯示／隱藏、上下調整順序；設定記在這台裝置（localStorage）。
// 欄位包含內建欄（姓名、Email、角色、權重、狀態）與自訂欄位（鍵為 `f:<欄位 id>`，AUTH-9）。
// 姓名欄固定顯示且在最前面（列的辨識依據）；其餘欄由使用者決定。
import { useCallback, useState } from "react";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { Switch } from "../../components/app/Switch";
import { button } from "../../components/app/styles";
import { t } from "../../i18n";

export type BuiltinColKey = "name" | "email" | "roles" | "level" | "status";
/** 內建欄或 `f:<自訂欄位 id>`。 */
export type MemberColKey = BuiltinColKey | `f:${string}`;
export const DEFAULT_ORDER: BuiltinColKey[] = ["name", "email", "roles", "level", "status"];
const KEY = "sg:member-columns";

export interface ColumnPrefs {
  order: MemberColKey[];
  hidden: MemberColKey[];
}

const isKey = (k: unknown): k is MemberColKey => typeof k === "string" && (DEFAULT_ORDER.includes(k as BuiltinColKey) || k.startsWith("f:"));

function read(): ColumnPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ColumnPrefs> | null;
    const known = (raw?.order ?? []).filter(isKey);
    const order = [...known, ...DEFAULT_ORDER.filter((k) => !known.includes(k))];
    const hidden = (raw?.hidden ?? []).filter((k) => isKey(k) && k !== "name");
    return { order: ["name", ...order.filter((k) => k !== "name")], hidden };
  } catch {
    return { order: DEFAULT_ORDER, hidden: [] };
  }
}

/** 已存的順序再加上新出現的欄（例如剛新增的自訂欄位，排在最後）。 */
export function orderedKeys(prefs: ColumnPrefs, available: MemberColKey[]): MemberColKey[] {
  return [...prefs.order.filter((k) => available.includes(k)), ...available.filter((k) => !prefs.order.includes(k))];
}

export function useColumnPrefs() {
  const [prefs, setPrefs] = useState<ColumnPrefs>(read);
  const update = useCallback((next: ColumnPrefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* 無痕模式：這次有效 */
    }
  }, []);
  return [prefs, update] as const;
}

export function ColumnsMenu({ prefs, onChange, available, labelOf }: { prefs: ColumnPrefs; onChange: (p: ColumnPrefs) => void; available: MemberColKey[]; labelOf: (key: MemberColKey) => string }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const list = orderedKeys(prefs, available);
  const hiddenCount = prefs.hidden.filter((k) => available.includes(k)).length;
  const changed = hiddenCount > 0 || list.join() !== available.join();

  function move(key: MemberColKey, delta: -1 | 1) {
    // 只在目前可用的欄之間交換；姓名欄固定在第一個，不參與移動。
    const order = [...list];
    const i = order.indexOf(key);
    const j = i + delta;
    if (j < 1 || j >= order.length) return;
    [order[i], order[j]] = [order[j]!, order[i]!];
    onChange({ ...prefs, order: [...order, ...prefs.order.filter((k) => !order.includes(k))] });
  }

  return (
    <>
      <button ref={setEl} type="button" className={button.sm.secondary} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <G.columns size={14} aria-hidden />
        {t("member.columns")}
        {hiddenCount > 0 && <span className="text-xs text-muted-foreground tabular-nums">{t("member.columns.hidden", { n: hiddenCount })}</span>}
      </button>
      <Popover anchor={el} open={open} onClose={() => setOpen(false)} width={288} label={t("member.columns")}>
        <div className="flex flex-col p-1">
          <p className="px-2 py-1 text-xs text-muted-foreground">{t("member.columns.hint")}</p>
          {list.map((key, idx) => {
            const locked = key === "name";
            const label = labelOf(key);
            return (
              <div key={key} className="flex min-h-11 items-center gap-1 rounded-md px-2 hover:bg-muted">
                <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
                <button type="button" className={button.sm.ghost} disabled={locked || idx <= 1} aria-label={`${label}：${t("member.columns.up")}`} onClick={() => move(key, -1)}>
                  <G.moveUp size={14} aria-hidden />
                </button>
                <button type="button" className={button.sm.ghost} disabled={locked || idx === list.length - 1} aria-label={`${label}：${t("member.columns.down")}`} onClick={() => move(key, 1)}>
                  <G.moveDown size={14} aria-hidden />
                </button>
                <Switch
                  label={`${label}：${t("member.columns.show")}`}
                  checked={!prefs.hidden.includes(key)}
                  disabled={locked}
                  onChange={(on) => onChange({ ...prefs, hidden: on ? prefs.hidden.filter((k) => k !== key) : [...prefs.hidden, key] })}
                />
              </div>
            );
          })}
          {changed && (
            <button type="button" className={`${button.sm.ghost} mt-1 self-start`} onClick={() => onChange({ order: DEFAULT_ORDER, hidden: [] })}>
              <G.undo size={14} aria-hidden />
              {t("member.columns.reset")}
            </button>
          )}
        </div>
      </Popover>
    </>
  );
}
