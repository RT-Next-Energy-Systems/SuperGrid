CREATE TABLE "external_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"kind" text DEFAULT 'component_platform' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"project_ids" uuid[],
	"webhook_url" text,
	"webhook_secret_encrypted" "bytea",
	"webhook_events" text[] DEFAULT '{}' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_idempotency" (
	"client_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "external_idempotency_client_id_idempotency_key_pk" PRIMARY KEY("client_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "external_inbound_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"source_system" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'processed' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"token_hash" text NOT NULL,
	"scopes" text[] DEFAULT '{}' NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "external_clients" ADD CONSTRAINT "external_clients_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_idempotency" ADD CONSTRAINT "external_idempotency_client_id_external_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."external_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_inbound_events" ADD CONSTRAINT "external_inbound_events_client_id_external_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."external_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_tokens" ADD CONSTRAINT "external_tokens_client_id_external_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."external_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_tokens" ADD CONSTRAINT "external_tokens_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "external_clients_slug_unique" ON "external_clients" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "external_idempotency_expires_idx" ON "external_idempotency" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "external_inbound_event_id_unique" ON "external_inbound_events" USING btree ("client_id","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "external_inbound_idem_unique" ON "external_inbound_events" USING btree ("client_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "external_inbound_created_idx" ON "external_inbound_events" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "external_tokens_hash_unique" ON "external_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "external_tokens_client_idx" ON "external_tokens" USING btree ("client_id");