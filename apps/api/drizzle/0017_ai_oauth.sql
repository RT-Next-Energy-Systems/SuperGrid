CREATE TABLE "ai_oauth_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_name" text NOT NULL,
	"redirect_uris" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_oauth_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"client_name" text NOT NULL,
	"client_host" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" text NOT NULL,
	"resource" text NOT NULL,
	"mode" text NOT NULL,
	"project_ids" uuid[] NOT NULL,
	"kb" boolean NOT NULL,
	"expires_in_days" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"grant_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_oauth_codes_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
CREATE TABLE "ai_oauth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_oauth_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "ai_tokens" ADD COLUMN "kind" text DEFAULT 'pat' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_tokens" ADD COLUMN "client_id" text;--> statement-breakpoint
ALTER TABLE "ai_tokens" ADD COLUMN "client_host" text;--> statement-breakpoint
ALTER TABLE "ai_oauth_codes" ADD CONSTRAINT "ai_oauth_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_oauth_codes" ADD CONSTRAINT "ai_oauth_codes_grant_id_ai_tokens_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."ai_tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_oauth_tokens" ADD CONSTRAINT "ai_oauth_tokens_grant_id_ai_tokens_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."ai_tokens"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_oauth_tokens_grant_idx" ON "ai_oauth_tokens" USING btree ("grant_id");