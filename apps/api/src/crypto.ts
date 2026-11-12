// 外部服務憑證的加密（NFR-4）。AES-256-GCM；金鑰由 BETTER_AUTH_SECRET 以 HKDF 衍生，
// 不需要另外管理一把密鑰。更換 BETTER_AUTH_SECRET 後須重新連線所有整合。
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = 1;

function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "supergrid", "integration-credentials", 32));
}

export interface Cipher {
  encrypt(value: unknown): Buffer;
  decrypt<T = unknown>(data: Buffer): T;
}

export function createCipher(secret: string): Cipher {
  const key = deriveKey(secret);
  return {
    encrypt(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
      return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
    },
    decrypt<T>(data: Buffer): T {
      if (data[0] !== VERSION) throw new Error("Unsupported credential format");
      const iv = data.subarray(1, 13);
      const tag = data.subarray(13, 29);
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(data.subarray(29)), decipher.final()]);
      return JSON.parse(plain.toString("utf8")) as T;
    },
  };
}
