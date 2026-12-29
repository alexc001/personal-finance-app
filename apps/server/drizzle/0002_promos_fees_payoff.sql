ALTER TABLE "accounts" ADD COLUMN "promo_rate_ppm" integer;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "promo_ends_on" date;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "annual_fee_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "monthly_fee_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "late_fee_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "overdraft_fee_cents" bigint;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "fees_reviewed_on" date;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "payoff_target_on" date;