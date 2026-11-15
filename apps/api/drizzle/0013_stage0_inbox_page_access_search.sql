-- 全站搜尋（OVR-5、ADR 0034）：pg_trgm 是 PostgreSQL 內建的 contrib 擴充，資料庫擁有者即可建立。
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "user_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_id" bigint NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"href" text NOT NULL,
	"project_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_page_grants" (
	"page_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"level" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kb_page_grants_page_id_user_id_pk" PRIMARY KEY("page_id","user_id"),
	CONSTRAINT "kb_page_grants_level" CHECK ("kb_page_grants"."level" in ('view', 'edit'))
);
--> statement-breakpoint
CREATE TABLE "kb_page_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"space_id" uuid,
	"name" text NOT NULL,
	"icon" text,
	"ydoc" "bytea",
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_synced_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_page_id" uuid NOT NULL,
	"ydoc" "bytea",
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_work_item_links" (
	"page_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "kb_work_item_links_page_id_work_item_id_source_pk" PRIMARY KEY("page_id","work_item_id","source"),
	CONSTRAINT "kb_work_item_links_source" CHECK ("kb_work_item_links"."source" in ('mention', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "work_item_id" uuid;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "cover" text;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "full_width" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "small_text" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "access" text DEFAULT 'inherit' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_page_grants" ADD CONSTRAINT "kb_page_grants_page_id_kb_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_page_grants" ADD CONSTRAINT "kb_page_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_page_templates" ADD CONSTRAINT "kb_page_templates_space_id_kb_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."kb_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_page_templates" ADD CONSTRAINT "kb_page_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_synced_blocks" ADD CONSTRAINT "kb_synced_blocks_source_page_id_kb_pages_id_fk" FOREIGN KEY ("source_page_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_synced_blocks" ADD CONSTRAINT "kb_synced_blocks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_work_item_links" ADD CONSTRAINT "kb_work_item_links_page_id_kb_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_work_item_links" ADD CONSTRAINT "kb_work_item_links_work_item_id_work_items_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_notifications_user_event_idx" ON "user_notifications" USING btree ("user_id","event_id");--> statement-breakpoint
CREATE INDEX "user_notifications_user_idx" ON "user_notifications" USING btree ("user_id","read_at","created_at");--> statement-breakpoint
CREATE INDEX "kb_page_templates_space_idx" ON "kb_page_templates" USING btree ("space_id");--> statement-breakpoint
CREATE INDEX "kb_work_item_links_item_idx" ON "kb_work_item_links" USING btree ("work_item_id");--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_work_item_id_work_items_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."work_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_items_title_trgm_idx" ON "work_items" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "work_items_body_trgm_idx" ON "work_items" USING gin ("body" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "kb_pages_title_trgm_idx" ON "kb_pages" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "kb_pages_text_trgm_idx" ON "kb_pages" USING gin ("text_content" gin_trgm_ops);--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_access" CHECK ("kb_pages"."access" in ('inherit', 'private', 'read', 'custom'));