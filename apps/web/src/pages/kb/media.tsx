// 知識庫的檔案附件、書籤卡片與嵌入（KB-50）。
// - 檔案：沿用 KB-25，單檔 10 MB，一律以附件下載（API 的標頭保證不在站內執行）。
// - 書籤：貼上網址後由 API 代抓標題與描述（SSRF 防護在後端）；失敗時退回網址卡片。
// - 嵌入：只有 API 白名單（EMBED_ALLOWED_HOSTS）內、https 的網址才畫 iframe，並加 sandbox；其餘只給連結。
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useState } from "react";
import { G } from "../../components/app/glyphs";
import { button } from "../../components/app/styles";
import { t } from "../../i18n";
import { api } from "../../lib/api";
import { embedSrc } from "../../lib/embed";

// ---------- 共用 ----------

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

let hostsReady: Promise<string[]> | null = null;
function loadEmbedHosts() {
  hostsReady ??= api<{ embedHosts: string[] }>("GET", "/kb/settings").then((r) => (r.ok ? r.data.embedHosts : []));
  return hostsReady;
}

function useEmbedHosts() {
  const [hosts, setHosts] = useState<string[] | null>(null);
  useEffect(() => void loadEmbedHosts().then(setHosts), []);
  return hosts;
}

function UrlInput({ placeholder, label, onSubmit, busy = false }: { placeholder: string; label: string; onSubmit: (url: string) => void; busy?: boolean }) {
  const [url, setUrl] = useState("");
  return (
    <form
      className="flex items-center gap-2 rounded-card border border-border bg-card p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (url.trim()) onSubmit(url.trim());
      }}
    >
      <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder={placeholder} aria-label={label} inputMode="url" autoCapitalize="off" autoCorrect="off" className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      <button type="submit" className={button.sm.primary} disabled={busy}>
        {t("kb.media.confirm")}
      </button>
    </form>
  );
}

// ---------- 檔案 ----------

function FileView({ node }: ReactNodeViewProps) {
  const { id, name, size } = node.attrs as { id: string; name: string; size: number };
  return (
    <NodeViewWrapper className="file-block" data-drag-handle>
      <a href={`/api/kb/attachments/${id}`} download={name} className="flex items-center gap-3 rounded-card border border-border bg-card px-3 py-2 text-sm no-underline hover:bg-accent/50" contentEditable={false}>
        <G.page size={18} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(Number(size) || 0)}</span>
        <G.download size={16} aria-label={t("kb.file.download")} className="shrink-0 text-muted-foreground" />
      </a>
    </NodeViewWrapper>
  );
}

export const FileBlock = Node.create({
  name: "fileBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { id: { default: "" }, name: { default: "" }, size: { default: 0 } };
  },
  parseHTML() {
    return [{ tag: "div[data-file-block]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-file-block": "" }, HTMLAttributes), String(node.attrs.name)];
  },
  renderText({ node }) {
    return `[${String(node.attrs.name)}](/api/kb/attachments/${String(node.attrs.id)})`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(FileView);
  },
});

// ---------- 書籤 ----------

interface BookmarkData {
  url: string;
  host: string;
  title: string;
  description: string;
  fallback: boolean;
}

function BookmarkView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const a = node.attrs as { url: string; host: string; title: string; description: string };
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function resolve(url: string) {
    setBusy(true);
    setFailed(false);
    const res = await api<BookmarkData>("GET", `/kb/bookmark?url=${encodeURIComponent(url)}`);
    setBusy(false);
    if (!res.ok) return setFailed(true);
    updateAttributes({ url: res.data.url, host: res.data.host, title: res.data.title, description: res.data.description });
  }

  if (!a.url) {
    return (
      <NodeViewWrapper className="bookmark-block">
        <div contentEditable={false} className="flex flex-col gap-1">
          {editor.isEditable && <UrlInput placeholder={t("kb.bookmark.placeholder")} label={t("kb.bookmark")} busy={busy} onSubmit={(u) => void resolve(u)} />}
          {failed && <p role="alert" className="text-xs text-danger">{t("kb.bookmark.invalid")}</p>}
        </div>
      </NodeViewWrapper>
    );
  }
  const safe = /^https?:\/\//i.test(a.url);
  return (
    <NodeViewWrapper className="bookmark-block" data-drag-handle>
      <a href={safe ? a.url : undefined} target="_blank" rel="noopener noreferrer nofollow" contentEditable={false} className="flex flex-col gap-1 rounded-card border border-border bg-card px-3 py-2 no-underline hover:bg-accent/50">
        <span className="flex items-center gap-2 text-sm font-medium">
          <G.link size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{a.title || a.host}</span>
        </span>
        {a.description && <span className="line-clamp-2 text-xs text-muted-foreground">{a.description}</span>}
        <span className="truncate text-xs text-muted-foreground">{a.host || a.url}</span>
      </a>
    </NodeViewWrapper>
  );
}

export const Bookmark = Node.create({
  name: "bookmark",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { url: { default: "" }, host: { default: "" }, title: { default: "" }, description: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-bookmark]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-bookmark": "" }, HTMLAttributes), String(node.attrs.url)];
  },
  renderText({ node }) {
    return String(node.attrs.url);
  },
  addNodeView() {
    return ReactNodeViewRenderer(BookmarkView);
  },
});

// ---------- 嵌入 ----------

function EmbedView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const url = String(node.attrs.url ?? "");
  const hosts = useEmbedHosts();
  if (!url) {
    return (
      <NodeViewWrapper className="embed-block">
        <div contentEditable={false}>{editor.isEditable && <UrlInput placeholder={t("kb.embed.placeholder")} label={t("kb.embed")} onSubmit={(u) => updateAttributes({ url: u })} />}</div>
      </NodeViewWrapper>
    );
  }
  const src = hosts ? embedSrc(url, hosts) : null;
  const safeLink = /^https?:\/\//i.test(url) ? url : undefined;
  return (
    <NodeViewWrapper className="embed-block" data-drag-handle>
      <div contentEditable={false}>
        {hosts === null ? (
          <p className="text-xs text-muted-foreground">{t("kb.embed.loading")}</p>
        ) : src ? (
          <div className="aspect-video w-full overflow-hidden rounded-md border border-border bg-muted">
            <iframe src={src} title={t("kb.embed")} loading="lazy" referrerPolicy="no-referrer" allowFullScreen sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" className="size-full" />
          </div>
        ) : (
          <p role="alert" className="rounded-card border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            {t("kb.embed.blocked")}{" "}
            {safeLink && (
              <a href={safeLink} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                {t("kb.embed.open")}
              </a>
            )}
          </p>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { url: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-embed]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-embed": "" }, HTMLAttributes), String(node.attrs.url)];
  },
  renderText({ node }) {
    return String(node.attrs.url);
  },
  addNodeView() {
    return ReactNodeViewRenderer(EmbedView);
  },
});
