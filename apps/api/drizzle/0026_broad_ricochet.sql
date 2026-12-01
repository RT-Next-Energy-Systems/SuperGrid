CREATE TABLE "kb_db_automations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"database_id" uuid NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"trigger" jsonb NOT NULL,
	"actions" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kb_db_templates" ADD COLUMN "recurrence" jsonb;--> statement-breakpoint
ALTER TABLE "kb_db_templates" ADD COLUMN "last_run_on" text;--> statement-breakpoint
ALTER TABLE "kb_db_automations" ADD CONSTRAINT "kb_db_automations_database_id_kb_pages_id_fk" FOREIGN KEY ("database_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_db_automations" ADD CONSTRAINT "kb_db_automations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kb_db_automations_db_idx" ON "kb_db_automations" USING btree ("database_id");