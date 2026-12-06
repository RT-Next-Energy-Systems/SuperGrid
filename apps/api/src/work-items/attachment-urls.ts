import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 產生任務附件的 HMAC-SHA256 簽章，讓 GitHub Camo 代理可以在沒有 SuperGrid session cookie 的情況下讀取圖片。
 */
export function signAttachment(secret: string, projectId: string, attachmentId: string): string {
  return createHmac("sha256", secret)
    .update(`work-item-attachment:${projectId}:${attachmentId}`)
    .digest("base64url");
}

/** 驗證任務附件的簽章是否有效（固定時間比對）。 */
export function verifyAttachmentSig(secret: string, projectId: string, attachmentId: string, sig: string): boolean {
  if (!secret || !sig) return false;
  const expected = signAttachment(secret, projectId, attachmentId);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const ATTACHMENT_URL_RE = /(?:https?:\/\/[^\s)"']+)?\/api\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/work-items\/attachments\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\?[^\s)"']*)?/gi;

/**
 * 將內文中的 SuperGrid 任務附件網址補齊公開 origin 與 HMAC 簽章，確保同步到 GitHub 後可被 Camo 正確讀取。
 */
export function rewriteAttachmentUrlsForGithub(body: string, origin: string, secret: string): string {
  if (!body || !origin || !secret) return body;
  const base = origin.replace(/\/+$/, "");
  return body.replace(ATTACHMENT_URL_RE, (match, projectId: string, attachmentId: string, query = "") => {
    if (/[?&]sig=/.test(query)) {
      return match.startsWith("/") ? `${base}${match}` : match;
    }
    const sig = signAttachment(secret, projectId, attachmentId);
    return `${base}/api/projects/${projectId}/work-items/attachments/${attachmentId}?sig=${sig}`;
  });
}
