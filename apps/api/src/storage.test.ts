import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createAttachmentStore, isFileUpload, isImageUpload, MAX_UPLOAD_BYTES, safeFileName } from "./storage.js";

const dirs: string[] = [];
afterAll(async () => {
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});
async function store() {
  const dir = await mkdtemp(join(tmpdir(), "sg-storage-"));
  dirs.push(dir);
  return { dir, store: createAttachmentStore(dir) };
}

describe("upload checks", () => {
  it("accepts only whitelisted, non-empty images under the limit", () => {
    expect(isImageUpload(new File(["x"], "a.png", { type: "image/png" }))).toBe(true);
    expect(isImageUpload(new File(["x"], "a.svg", { type: "image/svg+xml" }))).toBe(false);
    expect(isImageUpload(new File([], "a.png", { type: "image/png" }))).toBe(false);
    expect(isImageUpload(new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], "a.png", { type: "image/png" }))).toBe(false);
    expect(isImageUpload("not a file")).toBe(false);
  });
  it("accepts any non-empty file under the limit", () => {
    expect(isFileUpload(new File(["x"], "a.txt"))).toBe(true);
    expect(isFileUpload(new File([], "a.txt"))).toBe(false);
    expect(isFileUpload(undefined)).toBe(false);
  });
  it("strips path separators and control characters from file names", () => {
    expect(safeFileName("../evil.html")).toBe(".._evil.html");
    expect(safeFileName("a\u0000b")).toBe("a_b");
    expect(safeFileName("")).toBe("file");
  });
});

describe("createAttachmentStore", () => {
  it("stores files under a random name with a safe extension", async () => {
    const { dir, store: s } = await store();
    const saved = await s.saveFile(new File(["<script>"], "../evil.HTML", { type: "text/html" }));
    expect(dirname(saved.storagePath)).toBe(join(dir, "attachments"));
    expect(basename(saved.storagePath)).toBe(`${saved.id}.html`);
    expect(saved.fileName).toBe(".._evil.HTML");
    expect(await readFile(saved.storagePath, "utf8")).toBe("<script>");
    const odd = await s.saveFile(new File(["x"], "weird.ext-with-dash"));
    expect(basename(odd.storagePath)).toBe(`${odd.id}.bin`);
    expect(odd.mimeType).toBe("application/octet-stream");
  });
  it("stores an image and its thumbnail next to each other", async () => {
    const { store: s } = await store();
    const img = await s.saveImage(new File(["i"], "a.jpeg", { type: "image/jpeg" }));
    expect(basename(img.storagePath)).toBe(`${img.id}.jpg`);
    const thumb = await s.saveThumbnail(img.id, new File(["t"], "t.webp", { type: "image/webp" }));
    expect(basename(thumb)).toBe(`${img.id}.thumb.webp`);
  });
});
