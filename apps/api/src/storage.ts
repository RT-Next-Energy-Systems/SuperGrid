// 上傳檔案存在本機磁碟（ADR 0003）：知識庫圖片、一般附件、資料庫的檔案欄、任務內文貼圖共用同一個目錄與規則。
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** 單檔上限 10 MB。 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** 站內可直接顯示的圖片格式與副檔名；其他格式一律當一般附件（只能下載）。 */
export const IMAGE_TYPES: Readonly<Record<string, string>> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** 表單欄位是可接受的圖片：格式在白名單內、非空、不超過上限。 */
export function isImageUpload(value: unknown): value is File {
  return value instanceof File && !!IMAGE_TYPES[value.type] && value.size > 0 && value.size <= MAX_UPLOAD_BYTES;
}

/** 表單欄位是可接受的一般檔案：非空、不超過上限。 */
export function isFileUpload(value: unknown): value is File {
  return value instanceof File && value.size > 0 && value.size <= MAX_UPLOAD_BYTES;
}

/** 下載時顯示的檔名：去掉路徑分隔與控制字元，最長 255 字。 */
export function safeFileName(name: string) {
  return name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 255) || "file";
}

/** 存檔用的副檔名：只接受短的英數字，其他一律 bin（不讓使用者決定磁碟上的檔名）。 */
function safeExtension(name: string) {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "bin";
}

export function createAttachmentStore(dataDir = "./data") {
  const dir = resolve(dataDir, "attachments");

  async function write(name: string, file: File) {
    await mkdir(dir, { recursive: true });
    const path = join(dir, name);
    await writeFile(path, Buffer.from(await file.arrayBuffer()));
    return path;
  }

  return {
    /** 存圖片（呼叫前先以 isImageUpload 檢查）；縮圖與原圖同 id。 */
    async saveImage(file: File, id: string = randomUUID()) {
      return { id, storagePath: await write(`${id}.${IMAGE_TYPES[file.type]}`, file), mimeType: file.type };
    },
    async saveThumbnail(id: string, thumb: File) {
      return write(`${id}.thumb.${IMAGE_TYPES[thumb.type]}`, thumb);
    },
    /** 存一般檔案（呼叫前先以 isFileUpload 檢查）；MIME 過長或缺漏時當二進位檔。 */
    async saveFile(file: File) {
      const id = randomUUID();
      const storagePath = await write(`${id}.${safeExtension(file.name)}`, file);
      const mimeType = file.type && file.type.length <= 100 ? file.type : "application/octet-stream";
      return { id, storagePath, mimeType, fileName: safeFileName(file.name), sizeBytes: file.size };
    },
  };
}

export type AttachmentStore = ReturnType<typeof createAttachmentStore>;
