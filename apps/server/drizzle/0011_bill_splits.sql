DROP INDEX "ledger_bill_once";--> statement-breakpoint
ALTER TABLE "recurring_items" ADD COLUMN "pay_to_account_ids" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_bill_once" ON "ledger" USING btree ("recurring_id","pay_date",coalesce("to_account_id", '00000000-0000-0000-0000-000000000000'::uuid));