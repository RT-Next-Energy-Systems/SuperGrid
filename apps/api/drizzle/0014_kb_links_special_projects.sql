ALTER TABLE "projects" ADD COLUMN "kind" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "link_source_id" uuid;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "link_mode" text;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD COLUMN "import_source" jsonb;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_link_source_id_kb_pages_id_fk" FOREIGN KEY ("link_source_id") REFERENCES "public"."kb_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_kind" CHECK ("projects"."kind" in ('standard', 'kicad_library'));--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_link" CHECK (("kb_pages"."link_mode" is null) or ("kb_pages"."link_mode" in ('sync', 'copy')));