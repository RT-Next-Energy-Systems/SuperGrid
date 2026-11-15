// 圖片上傳前在瀏覽器縮小並產生縮圖（design.md 第 12 節）；上傳走 API，不經過即時連線（ADR 0003）。
import { api } from "../../lib/api";

const MAX_SIDE = 2000;
const THUMB_SIDE = 480;

async function resize(file: File, maxSide: number): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  if (scale === 1 && file.size < 2 * 1024 * 1024) {
    bitmap.close();
    return { blob: file, width, height };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const type = file.type === "image/png" || file.type === "image/gif" ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), type, 0.88));
  return { blob, width, height };
}

/** 縮小到上限邊長內（任務內文貼圖用，沒有縮圖）。 */
export async function shrinkImage(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  const { blob } = await resize(file, MAX_SIDE);
  return new File([blob], file.name, { type: blob.type || file.type });
}

/** 一般檔案附件（KB-50）：單檔 10 MB，一律以附件下載。 */
export async function uploadFile(pageId: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`/api/kb/pages/${pageId}/files`, { method: "POST", body: form, credentials: "same-origin" });
  if (!res.ok) throw new Error(`upload failed (${res.status})`);
  return (await res.json()) as { id: string; name: string; size: number };
}

export async function uploadImage(pageId: string, file: File) {
  const main = await resize(file, MAX_SIDE);
  const thumb = await resize(file, THUMB_SIDE);
  const form = new FormData();
  form.append("file", new File([main.blob], file.name, { type: main.blob.type || file.type }));
  form.append("thumbnail", new File([thumb.blob], `thumb-${file.name}`, { type: thumb.blob.type || file.type }));
  form.append("width", String(main.width));
  form.append("height", String(main.height));
  const res = await fetch(`/api/kb/pages/${pageId}/attachments`, { method: "POST", body: form, credentials: "same-origin" });
  if (!res.ok) throw new Error(`upload failed (${res.status})`);
  return (await res.json()) as { id: string; url: string };
}

export { api };
