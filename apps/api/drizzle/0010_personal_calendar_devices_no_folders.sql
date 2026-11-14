ALTER TABLE "kb_pages" DROP CONSTRAINT "kb_pages_kind";--> statement-breakpoint
-- KB-36：資料夾轉成一般頁面（保留標題、子頁面與順序）。
UPDATE "kb_pages" SET "kind" = 'page' WHERE "kind" = 'folder';--> statement-breakpoint
-- KB-35：團隊空間最上層只能放部門；舊的最上層頁面改放到第一個部門底下，不產生孤兒頁。
UPDATE "kb_pages" SET "parent_id" = (
  SELECT d."id" FROM "kb_pages" d WHERE d."kind" = 'department' AND d."deleted_at" IS NULL AND d."space_id" = "kb_pages"."space_id" ORDER BY d."position", d."created_at" LIMIT 1
)
WHERE "kind" IN ('page', 'database') AND "parent_id" IS NULL AND "deleted_at" IS NULL
  AND "space_id" IN (SELECT "id" FROM "kb_spaces" WHERE "kind" = 'team')
  AND EXISTS (SELECT 1 FROM "kb_pages" d WHERE d."kind" = 'department' AND d."deleted_at" IS NULL);--> statement-breakpoint
-- CAL-2：移除全組織共用的 Google Calendar（改為個人日曆）。同步紀錄隨目標一併刪除。
DELETE FROM "calendar_targets" WHERE "kind" = 'shared';--> statement-breakpoint
DELETE FROM "integration_connections" WHERE "provider" = 'google';--> statement-breakpoint
ALTER TABLE "calendar_targets" ALTER COLUMN "connection_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "device_name" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "client_hints" text;--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_targets_personal_unique" ON "calendar_targets" USING btree ("user_id") WHERE "calendar_targets"."kind" = 'personal';--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_kind" CHECK ("kb_pages"."kind" in ('page', 'department', 'database', 'row'));