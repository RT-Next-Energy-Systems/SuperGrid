// 頁面圖示選擇器（Notion 的頁面圖示）：常用表情符號格，可移除。
import { SmilePlus } from "lucide-react";
import { useState } from "react";
import { t } from "../../i18n";
import { Popover } from "./Popover";

const EMOJI = [
  "📄", "📝", "📚", "📖", "📌", "📎", "📅", "📊", "📈", "📉", "🗂️", "📁", "🗒️", "📋", "✅", "☑️",
  "💡", "🔧", "🛠️", "⚙️", "🔌", "🔋", "💻", "🖥️", "📱", "🧪", "🔬", "🧠", "🎯", "🚀", "🏁", "🏆",
  "⭐", "🔥", "❤️", "💬", "📣", "🔔", "🔒", "🔑", "🌱", "🌍", "☀️", "🌙", "⚡", "🧩", "🎨", "🎵",
  "🐛", "🧰", "🧾", "💰", "🛒", "🏠", "🏢", "👥", "👤", "🙂", "😀", "🤔", "👍", "🎉", "📦", "🔗",
];

export function EmojiPicker({ icon, canEdit, onPick }: { icon: string | null; canEdit: boolean; onPick: (icon: string | null) => void }) {
  const [el, setEl] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  if (!canEdit && !icon) return null;
  return (
    <>
      <button
        ref={setEl}
        type="button"
        disabled={!canEdit}
        aria-haspopup="dialog"
        aria-label={icon ? t("kb.icon.change") : t("kb.icon.add")}
        title={icon ? t("kb.icon.change") : t("kb.icon.add")}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-xl hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:hover:bg-transparent"
      >
        {icon ?? <SmilePlus size={20} strokeWidth={1.5} aria-hidden className="text-muted-foreground" />}
      </button>
      {open && (
        <Popover anchor={el} open onClose={() => setOpen(false)} width={296} label={t("kb.icon.add")}>
          <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground">
            <span>{t("kb.icon.add")}</span>
            {icon && <button type="button" className="hover:text-foreground" onClick={() => { onPick(null); setOpen(false); }}>{t("kb.icon.remove")}</button>}
          </div>
          <div className="grid grid-cols-8 gap-0.5 p-1">
            {EMOJI.map((e) => (
              <button key={e} type="button" aria-label={e} onClick={() => { onPick(e); setOpen(false); }} className="inline-flex size-8 items-center justify-center rounded-md text-lg hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
                {e}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}
