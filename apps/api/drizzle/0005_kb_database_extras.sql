CREATE TABLE "kb_db_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"name" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"cells" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ydoc" "bytea",
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "kb_db_templates" ADD CONSTRAINT "kb_db_templates_database_id_kb_pages_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kb_db_templates_db_idx" ON "kb_db_templates" USING btree ("database_id","position");