// 知識庫「嵌入」區塊（KB-50）：只有白名單網域、https 的網址才會被畫成 iframe；其餘一律不畫，只給連結。
// 白名單由 API 提供（`GET /kb/settings` 的 embedHosts，EMBED_ALLOWED_HOSTS 可設定）。前端每次渲染都檢查，
// 所以即使協作文件被寫入任意網址，也不會變成惡意 iframe。

const YOUTUBE_ID = /^[\w-]{6,20}$/;

function allowed(host: string, hosts: readonly string[]) {
  return hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

/** 回傳可放進 iframe 的網址；不允許時回傳 null。常見服務會轉成它們的嵌入網址。 */
export function embedSrc(input: string, hosts: readonly string[]): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!allowed(host, hosts)) return null;

  const youtube = (id: string | null | undefined) => (id && YOUTUBE_ID.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null);
  if (host === "youtu.be") return youtube(url.pathname.slice(1).split("/")[0]);
  if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com")) {
    const [, kind, id] = url.pathname.split("/");
    if (kind === "embed" || kind === "shorts" || kind === "live") return youtube(id);
    if (kind === "watch") return youtube(url.searchParams.get("v"));
    return null;
  }
  if (host === "vimeo.com" || host === "www.vimeo.com") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : null;
  }
  if (host === "figma.com" || host.endsWith(".figma.com")) return `https://www.figma.com/embed?embed_host=supergrid&url=${encodeURIComponent(url.toString())}`;
  return url.toString();
}
