DROP INDEX "connector_accounts_owner_label";--> statement-breakpoint
DROP INDEX "connector_accounts_connector";--> statement-breakpoint
CREATE UNIQUE INDEX "connector_accounts_connector_label" ON "connector_accounts" USING btree ("connector_id","label");--> statement-breakpoint
ALTER TABLE "connector_accounts" DROP COLUMN "owner_key";