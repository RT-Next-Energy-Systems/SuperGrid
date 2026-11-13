CREATE TABLE "kb_db_properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kb_db_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "kind" text DEFAULT 'page' NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "cells" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "last_edited_by" uuid;--> statement-breakpoint
ALTER TABLE "kb_db_properties" ADD CONSTRAINT "kb_db_properties_database_id_kb_pages_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_db_views" ADD CONSTRAINT "kb_db_views_database_id_kb_pages_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kb_db_properties_db_idx" ON "kb_db_properties" USING btree ("database_id","position");--> statement-breakpoint
CREATE INDEX "kb_db_views_db_idx" ON "kb_db_views" USING btree ("database_id","position");--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_last_edited_by_users_id_fk" FOREIGN KEY ("last_edited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_kind" CHECK ("kb_pages"."kind" in ('page', 'database', 'row'));