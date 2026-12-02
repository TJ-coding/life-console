CREATE TABLE "ext_files" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"plugin" text NOT NULL,
	"name" text NOT NULL,
	"type" text DEFAULT 'application/octet-stream' NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ext_files" ADD CONSTRAINT "ext_files_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ext_files_user_plugin_idx" ON "ext_files" USING btree ("user_id","plugin");