CREATE TABLE "kb_department_links" (
	"department_id" uuid NOT NULL,
	"related_id" uuid NOT NULL,
	CONSTRAINT "kb_department_links_department_id_related_id_pk" PRIMARY KEY("department_id","related_id"),
	CONSTRAINT "kb_department_links_distinct" CHECK ("kb_department_links"."department_id" <> "kb_department_links"."related_id")
);
--> statement-breakpoint
CREATE TABLE "kb_departments" (
	"page_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kb_pages" DROP CONSTRAINT "kb_pages_kind";--> statement-breakpoint
ALTER TABLE "kb_department_links" ADD CONSTRAINT "kb_department_links_department_id_kb_pages_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_department_links" ADD CONSTRAINT "kb_department_links_related_id_kb_pages_id_fk" FOREIGN KEY ("related_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_departments" ADD CONSTRAINT "kb_departments_page_id_kb_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."kb_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_departments" ADD CONSTRAINT "kb_departments_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kb_pages" ADD CONSTRAINT "kb_pages_kind" CHECK ("kb_pages"."kind" in ('page', 'folder', 'department', 'database', 'row'));