// 頁面封面（KB-46，Notion 的 Cover）：內建漸層，或上傳圖片。封面存在頁面上（`cover`）：
// `gradient:<名稱>` 或 `attachment:<附件 id>`；圖片由 API 提供，不接受任意網址（後端驗證）。
import { useRef, useState } from "react";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { button } from "../../components/app/styles";
import { ErrorText } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError } from "../../lib/api";
import { uploadImage } from "./images";

export const COVER_GRADIENTS = ["sunset", "ocean", "forest", "lavender", "rose", "amber", "mint", "slate"] as const;

export function coverStyle(cover: string | null): { className: string; style?: React.CSSProperties } | null {
  if (!cover) return null;
  if (cover.startsWith("gradient:")) return { className: `cover-gradient-${cover.slice("gradient:".length)}` };
  if (cover.startsWith("attachment:")) return { className: "bg-muted", style: { backgroundImage: `url(/api/kb/attachments/${cover.slice("attachment:".length)})`, backgroundSize: "cover", backgroundPosition: "center" } };
  return null;
}

export function CoverBanner({ pageId, cover, canEdit, onChange }: { pageId: string; cover: string; canEdit: boolean; onChange: (cover: string | null) => Promise<ApiError | null> }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const look = coverStyle(cover);
  if (!look) return null;
  return (
    <div className="group/cover relative -mx-1 h-36 sm:-mx-4 sm:h-48" data-testid="page-cover">
      <div className={`absolute inset-0 rounded-b-lg ${look.className}`} style={look.style} role="img" aria-label={t("kb.cover")} />
      {canEdit && (
        <div className="absolute bottom-2 right-3 flex gap-1 opacity-0 transition-opacity duration-120 focus-within:opacity-100 group-hover/cover:opacity-100 pointer-coarse:opacity-100">
          <button ref={setAnchor} type="button" className={button.sm.secondary} onClick={() => setOpen(true)}>
            {t("kb.cover.change")}
          </button>
          <button type="button" className={button.sm.secondary} onClick={() => void onChange(null)}>
            {t("kb.cover.remove")}
          </button>
        </div>
      )}
      {open && <CoverPicker pageId={pageId} anchor={anchor} current={cover} onClose={() => setOpen(false)} onPick={onChange} />}
    </div>
  );
}

/** 封面選擇：漸層色票與「上傳圖片」。上傳需要頁面 id。 */
export function CoverPicker({ pageId, anchor, current, onClose, onPick }: { pageId: string | undefined; anchor: HTMLElement | null; current: string | null; onClose: () => void; onPick: (cover: string | null) => Promise<ApiError | null> }) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const targetPage = pageId ?? window.location.pathname.split("/").pop() ?? "";

  async function choose(cover: string) {
    const err = await onPick(cover);
    if (err) return setError(err);
    onClose();
  }

  async function upload(f: File) {
    setBusy(true);
    setError(null);
    try {
      const { id } = await uploadImage(targetPage, f);
      await choose(`attachment:${id}`);
    } catch {
      setError({ error: "upload_failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover anchor={anchor} open onClose={onClose} width={300} label={t("kb.cover")}>
      <div className="flex flex-col gap-2 p-2">
        <h2 className="text-sm font-medium">{t("kb.cover")}</h2>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label={t("kb.cover.gradients")}>
          {COVER_GRADIENTS.map((g) => (
            <button
              key={g}
              type="button"
              aria-label={t(`kb.cover.gradient.${g}`)}
              aria-pressed={current === `gradient:${g}`}
              onClick={() => void choose(`gradient:${g}`)}
              className={`h-10 rounded-md border border-border cover-gradient-${g} ${current === `gradient:${g}` ? "ring-2 ring-ring" : ""} focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
            />
          ))}
        </div>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden aria-label={t("kb.cover.upload")} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
        <button type="button" className={button.sm.secondary} disabled={busy} onClick={() => file.current?.click()}>
          <G.image size={16} aria-hidden />
          {t("kb.cover.upload")}
        </button>
        <ErrorText error={error} />
      </div>
    </Popover>
  );
}
