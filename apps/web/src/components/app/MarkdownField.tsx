// Markdown 內文欄位（TSK-5、TSK-6）：「編輯／預覽」切換、輸入 @ 補全成員、貼上或拖放圖片（有提供上傳時）。
// 內文以 Markdown 文字儲存（相容 GitHub Issues）。預覽用 lib/markdown.tsx，不執行任何 HTML。
import { Textarea } from "@/components/ui/textarea";
import { useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { renderMarkdown } from "../../lib/markdown";
import { showToast } from "../../lib/toast";
import { G } from "./glyphs";
import { MenuItem, Popover } from "./Popover";
import { button } from "./styles";
import { Segmented } from "./Segmented";
import { EmptyState } from "./StateView";
import { isCommitEnter } from "../../lib/keys";

export interface MentionMember {
  id: string;
  name: string;
  email: string;
}

/** 提及用的帳號名稱：與後端 events/mentions.ts 一致，取 Email 的 @ 之前。 */
export function mentionHandle(m: MentionMember) {
  return m.email.split("@")[0]!;
}

const TRIGGER = /(^|[\s(（])@([A-Za-z0-9._-]{0,38})$/;

export function MarkdownField({
  id,
  value,
  onChange,
  disabled = false,
  members = [],
  onUploadImage,
  imageUnsupportedHint = false,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  members?: MentionMember[];
  /** 上傳圖片並回傳可放進 Markdown 的網址；沒有提供表示這個欄位不支援貼圖。 */
  onUploadImage?: (file: File) => Promise<string | null>;
  /** 不支援貼圖時，貼上圖片要不要提示原因（GitHub Issue）。 */
  imageUnsupportedHint?: boolean;
}) {
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const area = useRef<HTMLTextAreaElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    if (!query) return [];
    const q = query.text.toLowerCase();
    return members.filter((m) => !q || m.name.toLowerCase().includes(q) || mentionHandle(m).toLowerCase().startsWith(q)).slice(0, 6);
  }, [query, members]);

  function detect(el: HTMLTextAreaElement) {
    const before = el.value.slice(0, el.selectionStart);
    const m = TRIGGER.exec(before);
    setQuery(m ? { start: before.length - m[2]!.length - 1, text: m[2]! } : null);
    setActive(0);
  }

  function insertAt(el: HTMLTextAreaElement, from: number, to: number, text: string) {
    const next = el.value.slice(0, from) + text + el.value.slice(to);
    onChange(next);
    const caret = from + text.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  function pick(m: MentionMember) {
    const el = area.current;
    if (!el || !query) return;
    insertAt(el, query.start, el.selectionStart, `@${mentionHandle(m)} `);
    setQuery(null);
  }

  async function addImages(files: File[]) {
    const el = area.current;
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!el || images.length === 0) return false;
    if (!onUploadImage) {
      if (imageUnsupportedHint) showToast({ message: t("task.image.unsupported") });
      return imageUnsupportedHint;
    }
    setUploading(true);
    for (const file of images) {
      const url = await onUploadImage(file);
      if (!url) {
        showToast({ tone: "error", message: t("task.image.failed") });
        continue;
      }
      insertAt(el, el.selectionStart, el.selectionEnd, `\n![${file.name.replace(/[[\]]/g, "")}](${url})\n`);
    }
    setUploading(false);
    return true;
  }

  return (
    <div className="flex flex-col gap-2">
      <Segmented
        label={t("md.mode")}
        value={mode}
        onChange={setMode}
        options={[
          { value: "edit", label: t("md.edit") },
          { value: "preview", label: t("md.preview") },
        ]}
      />
      {mode === "edit" ? (
        <div ref={setAnchor} className="relative">
          <Textarea
            id={id}
            ref={area}
            value={value}
            disabled={disabled}
            placeholder={members.length > 0 ? t("md.placeholder") : undefined}
            onChange={(e) => {
              onChange(e.target.value);
              detect(e.target);
            }}
            onClick={(e) => detect(e.currentTarget)}
            onKeyUp={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") detect(e.currentTarget);
            }}
            onBlur={(e) => {
              if (!e.relatedTarget || !(e.relatedTarget as HTMLElement).closest?.("[data-popover]")) setQuery(null);
            }}
            onKeyDown={(e) => {
              if (!query || matches.length === 0) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => (a + 1) % matches.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a - 1 + matches.length) % matches.length);
              } else if (isCommitEnter(e) || e.key === "Tab") {
                e.preventDefault();
                pick(matches[active]!);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setQuery(null);
              }
            }}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (files.some((f) => f.type.startsWith("image/"))) {
                e.preventDefault();
                void addImages(files);
              }
            }}
            onDrop={(e) => {
              const files = [...e.dataTransfer.files];
              if (files.some((f) => f.type.startsWith("image/"))) {
                e.preventDefault();
                void addImages(files);
              }
            }}
            className={`min-h-32 w-full resize-y`}
          />
          <div className="mt-1 flex items-center gap-2">
            {(onUploadImage || imageUnsupportedHint) && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  multiple
                  hidden
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (files.length > 0) void addImages(files);
                  }}
                />
                <button type="button" disabled={disabled || uploading} onClick={() => (onUploadImage ? fileInput.current?.click() : showToast({ message: t("task.image.unsupported") }))} className={button.sm.ghost}>
                  <G.image size={16} aria-hidden />
                  {t("md.addImage")}
                </button>
              </>
            )}
            {uploading && <span className="text-xs text-muted-foreground">{t("md.uploading")}</span>}
          </div>
          {query && matches.length > 0 && (
            <Popover anchor={anchor} open onClose={() => setQuery(null)} onOpenAutoFocus={(e) => e.preventDefault()} width={240} label={t("md.mention")}>
              {matches.map((m, i) => (
                <MenuItem key={m.id} keepFocus active={i === active} onClick={() => pick(m)} trailing={<span className="font-mono text-xs text-muted-foreground">@{mentionHandle(m)}</span>}>
                  {m.name}
                </MenuItem>
              ))}
            </Popover>
          )}
        </div>
      ) : (
        <div className="min-h-32 rounded-md border border-border bg-background px-3 py-2 text-sm">
          {value.trim() ? renderMarkdown(value) : <EmptyState compact>{t("md.empty")}</EmptyState>}
        </div>
      )}
    </div>
  );
}
