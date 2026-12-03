CREATE TABLE "upload_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"plugin" text NOT NULL,
	"spec" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ext_files" ADD COLUMN "idem_key" text;--> statement-breakpoint
ALTER TABLE "ext_files" ADD COLUMN "variant_of" text;--> statement-breakpoint
ALTER TABLE "ext_files" ADD COLUMN "variant" text;--> statement-breakpoint
ALTER TABLE "upload_tickets" ADD CONSTRAINT "upload_tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "upload_tickets_user_idx" ON "upload_tickets" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ext_files_idem_key" ON "ext_files" USING btree ("user_id","plugin","idem_key") WHERE idem_key is not null;--> statement-breakpoint
CREATE INDEX "ext_files_variant_of_idx" ON "ext_files" USING btree ("variant_of");