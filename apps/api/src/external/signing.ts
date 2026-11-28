// Outbound Webhook HMAC-SHA256 簽章與驗證（ADR 0051）。
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const WEBHOOK_TOLERANCE_SECONDS = 300;

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

export function signWebhookPayload(secret: string, rawBody: string, timestampSec = Math.floor(Date.now() / 1000)): string {
  const mac = createHmac("sha256", secret).update(`${timestampSec}.${rawBody}`).digest("hex");
  return `t=${timestampSec},v1=${mac}`;
}

export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  signatureHeader: string | undefined,
  nowSec = Math.floor(Date.now() / 1000),
  toleranceSec = WEBHOOK_TOLERANCE_SECONDS,
): boolean {
  if (!signatureHeader) return false;
  let t: number | null = null;
  let v1: string | null = null;
  for (const part of signatureHeader.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && v) t = Number(v);
    else if (k === "v1" && v) v1 = v;
  }
  if (t === null || !Number.isFinite(t) || !v1) return false;
  if (Math.abs(nowSec - t) > toleranceSec) return false;

  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(v1, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
