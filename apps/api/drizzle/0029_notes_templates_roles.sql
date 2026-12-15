CREATE TABLE "member_field_values" (
	"user_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_field_values_user_id_field_id_pk" PRIMARY KEY("user_id","field_id")
);
--> statement-breakpoint
CREATE TABLE "member_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"priority" text,
	"labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_by" uuid,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_status" CHECK ("notes"."status" in ('open','done')),
	CONSTRAINT "notes_priority" CHECK ("notes"."priority" is null or "notes"."priority" in ('low','medium','high','urgent'))
);
--> statement-breakpoint
-- #100：範本改為全平台共用。原本各專案的範本搬進同一個庫，同名的在名稱後加上專案名稱區分。
UPDATE "work_item_templates" t SET "name" = left(t."name" || '（' || p."name" || '）', 100)
FROM "projects" p
WHERE p."id" = t."project_id"
  AND EXISTS (SELECT 1 FROM "work_item_templates" o WHERE o."name" = t."name" AND o."id" <> t."id");
--> statement-breakpoint
ALTER TABLE "work_item_templates" DROP CONSTRAINT "work_item_templates_project_id_projects_id_fk";
--> statement-breakpoint
DROP INDEX "work_item_templates_project_idx";--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "member_field_values" ADD CONSTRAINT "member_field_values_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_field_values" ADD CONSTRAINT "member_field_values_field_id_member_fields_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."member_fields"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_field_values" ADD CONSTRAINT "member_field_values_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_fields" ADD CONSTRAINT "member_fields_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_field_values_field_idx" ON "member_field_values" USING btree ("field_id");--> statement-breakpoint
CREATE INDEX "member_fields_position_idx" ON "member_fields" USING btree ("position");--> statement-breakpoint
CREATE INDEX "notes_project_idx" ON "notes" USING btree ("project_id","updated_at");--> statement-breakpoint
CREATE INDEX "notes_owner_personal_idx" ON "notes" USING btree ("owner_id","updated_at") WHERE "notes"."project_id" is null;--> statement-breakpoint
CREATE INDEX "notes_deleted_idx" ON "notes" USING btree ("deleted_at") WHERE "notes"."deleted_at" is not null;--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_parent_id_roles_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."roles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_item_templates_name_idx" ON "work_item_templates" USING btree ("name");--> statement-breakpoint
ALTER TABLE "work_item_templates" DROP COLUMN "project_id";--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_parent_not_self" CHECK ("roles"."parent_id" is null or "roles"."parent_id" <> "roles"."id");