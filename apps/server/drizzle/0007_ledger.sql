CREATE TYPE "public"."ledger_kind" AS ENUM('transfer', 'card_payment', 'loan_payment', 'paycheck', 'income', 'bill', 'refund');--> statement-breakpoint
CREATE TABLE "ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "ledger_kind" NOT NULL,
	"occurred_on" date NOT NULL,
	"amount_cents" bigint NOT NULL,
	"from_account_id" uuid,
	"to_account_id" uuid,
	"category_id" uuid,
	"recurring_id" uuid,
	"income_id" uuid,
	"pay_date" date,
	"description" text,
	"note" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_amount_positive" CHECK ("ledger"."amount_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "merchant" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "income_sources" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "income_sources" ADD COLUMN "varies" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "income_sources" ADD COLUMN "posted_through" date;--> statement-breakpoint
ALTER TABLE "recurring_items" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "recurring_items" ADD COLUMN "pay_to_account_id" uuid;--> statement-breakpoint
ALTER TABLE "recurring_items" ADD COLUMN "posted_through" date;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_from_account_id_accounts_id_fk" FOREIGN KEY ("from_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_to_account_id_accounts_id_fk" FOREIGN KEY ("to_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_category_id_budget_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."budget_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_recurring_id_recurring_items_id_fk" FOREIGN KEY ("recurring_id") REFERENCES "public"."recurring_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_income_id_income_sources_id_fk" FOREIGN KEY ("income_id") REFERENCES "public"."income_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_user_date_idx" ON "ledger" USING btree ("user_id","occurred_on");--> statement-breakpoint
CREATE INDEX "ledger_from_idx" ON "ledger" USING btree ("from_account_id");--> statement-breakpoint
CREATE INDEX "ledger_to_idx" ON "ledger" USING btree ("to_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_bill_once" ON "ledger" USING btree ("recurring_id","pay_date");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "income_sources" ADD CONSTRAINT "income_sources_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_items" ADD CONSTRAINT "recurring_items_pay_to_account_id_accounts_id_fk" FOREIGN KEY ("pay_to_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_account_idx" ON "expenses" USING btree ("account_id");