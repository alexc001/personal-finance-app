ALTER TABLE "accounts" ADD COLUMN "pending_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "pending_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "clear_mode" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "cleared_on" date;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "cleared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "from_clear_mode" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "from_cleared_on" date;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "from_cleared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "to_clear_mode" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "to_cleared_on" date;--> statement-breakpoint
ALTER TABLE "ledger" ADD COLUMN "to_cleared_at" timestamp with time zone;