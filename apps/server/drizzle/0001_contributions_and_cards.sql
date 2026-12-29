ALTER TABLE "accounts" ADD COLUMN "contributed_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "employer_contributed_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "credit_limit_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "statement_day" smallint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "due_day" smallint;--> statement-breakpoint
ALTER TABLE "balance_snapshots" ADD COLUMN "contributed_cents" bigint;--> statement-breakpoint
ALTER TABLE "balance_snapshots" ADD COLUMN "employer_contributed_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_statement_day" CHECK ("accounts"."statement_day" is null or "accounts"."statement_day" between 1 and 31);--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_due_day" CHECK ("accounts"."due_day" is null or "accounts"."due_day" between 1 and 31);