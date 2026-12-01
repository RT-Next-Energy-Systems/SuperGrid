// 知識庫即時協作（KB-3、KB-4、KB-11 至 KB-13、ADR 0003），使用 Hocuspocus（MIT）。
// 第一階段與 API 同一個行程（Pi 資源有限），掛在 /collab 的 WebSocket 上。
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { Hocuspocus } from "@hocuspocus/server";
import { WebSocketServer } from "ws";
import * as Y from "yjs";
import type { AuthService } from "../auth/auth.js";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import { kbSyncedBlocks } from "../db/schema-kb.js";
import { loadAccess } from "../permissions/access.js";
import {
  createVersion,
  type KbService,
  loadDocumentState,
  maxEditors,
  pageAccessOnly,
  appendContent, replaceContent,
  storeDocument,
  VERSION_IDLE_MS,
} from "./service.js";

export interface CollabContext {
  userId: string;
  name: string;
  pageId: string;
  readOnly: boolean;
  reason: "editor" | "no_permission" | "editor_limit" | "locked";
}

const PREFIX = "kb:";
export const RECHECK_MS = 5_000;

const SYNC_PREFIX = "sync:";

function syncIdOf(documentName: string) {
  if (!documentName.startsWith(SYNC_PREFIX)) return null;
  const id = documentName.slice(SYNC_PREFIX.length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function pageIdOf(documentName: string) {
  if (!documentName.startsWith(PREFIX)) return null;
  const id = documentName.slice(PREFIX.length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/**
 * 房間對應到「用哪一頁的權限」：頁面房間是頁面自己；同步區塊房間（sync:<id>）一律看來源頁（KB-52、ADR 0033）。
 * 來源頁已刪除或同步區塊不存在時回傳 null（拒絕連線）。
 */
async function permissionPageOf(db: Db, documentName: string): Promise<string | null> {
  const pageId = pageIdOf(documentName);
  if (pageId) return pageId;
  const syncId = syncIdOf(documentName);
  if (!syncId) return null;
  const [row] = await db.select({ source: kbSyncedBlocks.sourcePageId }).from(kbSyncedBlocks).where(eq(kbSyncedBlocks.id, syncId));
  return row?.source ?? null;
}

export function createCollab(db: Db, auth: AuthService, appUrl = "") {
  const versionTimers = new Map<string, NodeJS.Timeout>();
  const lastEditor = new Map<string, string>();

  function scheduleVersion(pageId: string) {
    // KB-10：停止編輯 10 分鐘後建立一個版本。不把 Y.Doc 捕獲在計時器裡，避免卸載後仍釘在記憶體（ADR 0003）。
    clearTimeout(versionTimers.get(pageId));
    versionTimers.set(
      pageId,
      setTimeout(() => {
        versionTimers.delete(pageId);
        const editor = lastEditor.get(pageId) ?? null;
        lastEditor.delete(pageId);
        void (async () => {
          const loaded = hocuspocus.documents.get(PREFIX + pageId);
          if (loaded) {
            await createVersion(db, pageId, loaded, editor);
            return;
          }
          const state = await loadDocumentState(db, pageId);
          if (!state) return;
          const temp = new Y.Doc();
          try {
            Y.applyUpdate(temp, new Uint8Array(state));
            await createVersion(db, pageId, temp, editor);
          } finally {
            temp.destroy();
          }
        })().catch((err) => console.error("[collab] version failed", err));
      }, VERSION_IDLE_MS),
    );
  }

  const hocuspocus = new Hocuspocus<CollabContext>({
    debounce: 2_000,
    maxDebounce: 10_000,
    // 閒置文件自動從記憶體卸載（ADR 0003）。
    unloadImmediately: true,

    async onAuthenticate(data) {
      const pageId = await permissionPageOf(db, data.documentName);
      if (!pageId) throw new Error("unknown document");
      // 瀏覽器的 cookie 會隨 WebSocket 升級請求送出；以登入工作階段驗證身分。
      const user = await auth.getUser(data.requestHeaders);
      if (!user?.isActive) throw new Error("unauthenticated");
      const access = await loadAccess(db, user.id);
      const page = await pageAccessOnly(db, pageId, { id: user.id, access });
      if (!page?.access.canView) throw new Error("forbidden");

      let reason: CollabContext["reason"] = "editor";
      // 鎖定（KB-43）：有編輯權限但頁面被鎖，唯讀進入並說明原因。
      if (!page.access.canEdit) reason = page.access.locked && page.access.canEditUnlocked ? "locked" : "no_permission";
      else {
        // KB-3、KB-4：超過同時編輯上限的人以唯讀方式進入。
        const doc = data.instance.documents.get(data.documentName);
        const editors = doc ? doc.getConnections().filter((c) => !c.readOnly).length : 0;
        if (editors >= (await maxEditors(db))) reason = "editor_limit";
      }
      const readOnly = reason !== "editor";
      data.connectionConfig.readOnly = readOnly;
      return { userId: user.id, name: user.name, pageId, readOnly, reason };
    },

    async connected(data) {
      // 讓前端顯示唯讀原因（KB-4）。
      data.connection.sendStateless(JSON.stringify({ type: "access", readOnly: data.context.readOnly, reason: data.context.reason }));
    },

    async onLoadDocument(data) {
      const syncId = syncIdOf(data.documentName);
      if (syncId) {
        const [row] = await db.select({ ydoc: kbSyncedBlocks.ydoc }).from(kbSyncedBlocks).where(eq(kbSyncedBlocks.id, syncId));
        if (row?.ydoc) Y.applyUpdate(data.document, new Uint8Array(row.ydoc));
        return;
      }
      const pageId = pageIdOf(data.documentName);
      if (!pageId) return;
      const state = await loadDocumentState(db, pageId);
      if (state) Y.applyUpdate(data.document, new Uint8Array(state));
    },

    async onChange(data) {
      const pageId = pageIdOf(data.documentName);
      if (!pageId) return;
      if (data.context?.userId) lastEditor.set(pageId, data.context.userId);
      scheduleVersion(pageId);
    },

    async onStoreDocument(data) {
      // 同步區塊的內容只存在 kb_synced_blocks，不併入任何頁面的 text_content（避免透過副本頁洩漏來源頁內容，ADR 0033）。
      const syncId = syncIdOf(data.documentName);
      if (syncId) {
        await db.update(kbSyncedBlocks).set({ ydoc: Buffer.from(Y.encodeStateAsUpdate(data.document)) }).where(eq(kbSyncedBlocks.id, syncId));
        return;
      }
      const pageId = pageIdOf(data.documentName);
      if (pageId) await storeDocument(db, pageId, data.document, data.lastContext?.userId ?? lastEditor.get(pageId) ?? null, appUrl);
    },
  });

  /** KB-12：定期重新檢查權限，被移除權限的連線在數秒內中斷。 */
  async function recheck() {
    // 同一輪檢查內，同一個人（多個分頁、多份文件）只查一次身分與權限，同一個人對同一頁只查一次頁面權限。
    const accessOf = new Map<string, Promise<Awaited<ReturnType<typeof loadAccess>> | null>>();
    const pageAccessOf = new Map<string, Promise<Awaited<ReturnType<typeof pageAccessOnly>> | null>>();
    const userAccess = (userId: string) => {
      let p = accessOf.get(userId);
      if (!p) {
        p = db
          .select({ isActive: users.isActive })
          .from(users)
          .where(eq(users.id, userId))
          .then(([u]) => (u?.isActive ? loadAccess(db, userId) : null));
        accessOf.set(userId, p);
      }
      return p;
    };
    const pageAccess = (userId: string, pageId: string) => {
      const key = `${userId}:${pageId}`;
      let p = pageAccessOf.get(key);
      if (!p) {
        p = userAccess(userId).then((access) => (access ? pageAccessOnly(db, pageId, { id: userId, access }) : null));
        pageAccessOf.set(key, p);
      }
      return p;
    };
    for (const [name, document] of hocuspocus.documents) {
      const pageId = await permissionPageOf(db, name);
      if (!pageId) {
        // 同步區塊已不存在：中斷所有連線。
        for (const connection of document.getConnections()) connection.close({ code: 4403, reason: "forbidden" });
        continue;
      }
      for (const connection of document.getConnections()) {
        const ctx = connection.context as CollabContext | undefined;
        if (!ctx) continue;
        try {
          const page = await pageAccess(ctx.userId, pageId);
          const lostView = !page?.access.canView;
          const lostEdit = !connection.readOnly && !page?.access.canEdit;
          // 失去編輯權限也中斷：重新連線後會以唯讀方式進入。
          if (lostView || lostEdit) connection.close({ code: 4403, reason: lostView ? "forbidden" : "read-only" });
        } catch (err) {
          console.error("[collab] recheck failed", err);
        }
      }
    }
  }
  const timer = setInterval(() => void recheck(), RECHECK_MS);
  timer.unref();

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  function handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== "/collab") return false;
    wss.handleUpgrade(request, socket, head, (ws) => {
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers)) {
        if (typeof value === "string") headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(", "));
      }
      // Hocuspocus 4 不自行監聽 socket：由這裡轉交訊息、關閉與 pong（與 @hocuspocus/server 內建的 Server 相同）。
      const connection = hocuspocus.handleConnection(ws, new Request(`http://localhost${request.url}`, { headers }));
      ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
        const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data);
        connection.handleMessage(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      });
      ws.on("close", (code, reason) => connection.handleClose({ code, reason: reason.toString() }));
      ws.on("pong", () => connection.touch());
      ws.on("error", (err) => console.error("[collab] websocket error", err.message));
    });
    return true;
  }

  const service: KbService = {
    async restore(pageId, snapshot, userId = null) {
      const connection = await hocuspocus.openDirectConnection(`${PREFIX}${pageId}`);
      try {
        // 先把還原前的內容留成一個版本，之後想反悔也找得回來。
        await createVersion(db, pageId, connection.document as unknown as Y.Doc, userId);
        await connection.transact((doc) => replaceContent(doc, new Uint8Array(snapshot)));
      } finally {
        await connection.disconnect();
      }
    },
    async append(pageId, content, userId = null) {
      const connection = await hocuspocus.openDirectConnection(`${PREFIX}${pageId}`);
      try {
        const versionId = await createVersion(db, pageId, connection.document as unknown as Y.Doc, userId);
        await connection.transact((doc) => appendContent(doc, content));
        return versionId;
      } finally {
        await connection.disconnect();
      }
    },
  };

  async function close() {
    clearInterval(timer);
    hocuspocus.flushPendingStores();
    for (const t of versionTimers.values()) clearTimeout(t);
    wss.close();
  }

  return { hocuspocus, handleUpgrade, service, close, recheck };
}
