// 知識庫「嵌入」區塊允許的網域（KB-50）：只有白名單內的網域才會被畫成 iframe（前端再加 sandbox）。
// 預設是常見的影片、設計與文件服務；管理員可用 EMBED_ALLOWED_HOSTS 取代（逗號分隔，含子網域）。
export const DEFAULT_EMBED_HOSTS = ["youtube.com", "youtube-nocookie.com", "youtu.be", "vimeo.com", "figma.com", "docs.google.com", "drive.google.com", "loom.com", "miro.com"] as const;

export function embedHosts(configured: readonly string[] | undefined): string[] {
  const list = (configured ?? []).map((h) => h.trim().toLowerCase()).filter((h) => /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(h));
  return list.length > 0 ? list : [...DEFAULT_EMBED_HOSTS];
}
