// 成員表的「欄位」設定（#49）：每欄可顯示／隱藏、上下調整順序；設定記在這台裝置（localStorage）。
// 姓名欄固定顯示且在最前面（列的辨識依據）；其餘欄由使用者決定。
import { useCallback, useState } from "react";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { Switch } from "../../components/app/Switch";
import { button } from "../../components/app/styles";
import { t } from "../../i18n";

export type MemberColKey = "name" | "email" | "roles" | "level" | "status";
export const DEFAULT_ORDER: MemberColKey[] = ["name", "email", "roles", "level", "status"];
const KEY = "sg:member-columns";

export interface ColumnPrefs {
  order: MemberColKey[];
  hidden: MemberColKey[];
}

function read(): ColumnPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ColumnPrefs> | null;
    const known = (raw?.order ?? []).filter((k): k is MemberColKey => DEFAULT_ORDER.includes(k as MemberColKey));
    const order = [...known, ...DEFAULT_ORDER.filter((k) => !known.includes(k))];
    const hidden = (raw?.hidden ?? []).filter((k): k is MemberColKey => DEFAULT_ORDER.includes(k as MemberColKey) && k !== "name");
    return { order: ["name", ...order.filter((k) => k !== "name")], hidden };
  } catch {
    return { order: DEFAULT_ORDER, hidden: [] };
  }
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

export function ColumnsMenu({ prefs, onChange, available }: { prefs: ColumnPrefs; onChange: (p: ColumnPrefs) => void; available: MemberColKey[] }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const list = prefs.order.filter((k) => available.includes(k));
  const changed = prefs.hidden.length > 0 || list.join() !== DEFAULT_ORDER.filter((k) => available.includes(k)).join();

  function move(key: MemberColKey, delta: -1 | 1) {
    const i = prefs.order.indexOf(key);
    // 與相鄰的「可用」欄交換；姓名欄固定在第一個，不參與移動。
    let j = i + delta;
    while (j > 0 && j < prefs.order.length && !available.includes(prefs.order[j]!)) j += delta;
    if (j < 1 || j >= prefs.order.length) return;
    const order = [...prefs.order];
    [order[i], order[j]] = [order[j]!, order[i]!];
    onChange({ ...prefs, order });
  }

  return (
    <>
      <button ref={setEl} type="button" className={button.sm.secondary} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <G.columns size={14} aria-hidden />
        {t("member.columns")}
        {prefs.hidden.length > 0 && <span className="text-xs text-muted-foreground tabular-nums">{t("member.columns.hidden", { n: prefs.hidden.length })}</span>}
      </button>
      <Popover anchor={el} open={open} onClose={() => setOpen(false)} width={288} label={t("member.columns")}>
        <div className="flex flex-col p-1">
          <p className="px-2 py-1 text-xs text-muted-foreground">{t("member.columns.hint")}</p>
          {list.map((key, idx) => {
            const locked = key === "name";
            return (
              <div key={key} className="flex min-h-11 items-center gap-1 rounded-md px-2 hover:bg-muted">
                <span className="min-w-0 flex-1 truncate text-sm">{t(`member.col.${key}`)}</span>
                <button type="button" className={button.sm.ghost} disabled={locked || idx <= 1} aria-label={`${t(`member.col.${key}`)}：${t("member.columns.up")}`} onClick={() => move(key, -1)}>
                  <G.moveUp size={14} aria-hidden />
                </button>
                <button type="button" className={button.sm.ghost} disabled={locked || idx === list.length - 1} aria-label={`${t(`member.col.${key}`)}：${t("member.columns.down")}`} onClick={() => move(key, 1)}>
                  <G.moveDown size={14} aria-hidden />
                </button>
                <Switch
                  label={`${t(`member.col.${key}`)}：${t("member.columns.show")}`}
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
