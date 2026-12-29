CREATE TABLE "credit_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"limit_cents" bigint NOT NULL,
	"effective_on" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "credit_limits" ADD CONSTRAINT "credit_limits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_limits" ADD CONSTRAINT "credit_limits_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_limits_account_idx" ON "credit_limits" USING btree ("account_id","effective_on");--> statement-breakpoint
CREATE INDEX "credit_limits_user_idx" ON "credit_limits" USING btree ("user_id");--> statement-breakpoint
INSERT INTO "credit_limits" ("user_id", "account_id", "limit_cents", "effective_on")
SELECT a."user_id", a."id", a."credit_limit_cents",
  COALESCE(a."opened_on", (SELECT MIN(s."as_of") FROM "balance_snapshots" s WHERE s."account_id" = a."id"), a."created_at"::date)
FROM "accounts" a WHERE a."credit_limit_cents" IS NOT NULL;
