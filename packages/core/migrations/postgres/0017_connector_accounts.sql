CREATE TABLE "connector_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"connector_id" text NOT NULL,
	"owner_key" text NOT NULL,
	"label" text NOT NULL,
	"auth" text NOT NULL,
	"status" text NOT NULL,
	"client_token_url" text,
	"client_id" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
-- ADR 0024: each Connector becomes one account of itself. The account takes the Connector's id, so
-- the credential kept under `connector:<id>` stays its own, and its name as label, so its tools
-- keep their names.
INSERT INTO "connector_accounts" ("id", "connector_id", "owner_key", "label", "auth", "status", "client_token_url", "client_id", "created_by", "created_at", "updated_at") SELECT "id", "id", "owner_key", "name", "auth", "status", "client_token_url", "client_id", "created_by", "created_at", "updated_at" FROM "connectors";--> statement-breakpoint
ALTER TABLE "connector_sign_ins" DROP CONSTRAINT "connector_sign_ins_connector_id_connectors_id_fk";
--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ALTER COLUMN "server_url" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ADD COLUMN "account_id" text;--> statement-breakpoint
-- A sign-in in progress signs in the account its Connector became.
UPDATE "connector_sign_ins" SET "account_id" = "connector_id";--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ALTER COLUMN "account_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connectors" ADD COLUMN "catalog_id" text;--> statement-breakpoint
ALTER TABLE "connector_accounts" ADD CONSTRAINT "connector_accounts_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connector_accounts_owner_label" ON "connector_accounts" USING btree ("owner_key","label");--> statement-breakpoint
CREATE INDEX "connector_accounts_connector" ON "connector_accounts" USING btree ("connector_id");--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ADD CONSTRAINT "connector_sign_ins_account_id_connector_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."connector_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connectors" DROP COLUMN "auth";--> statement-breakpoint
ALTER TABLE "connectors" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "connectors" DROP COLUMN "client_token_url";--> statement-breakpoint
ALTER TABLE "connectors" DROP COLUMN "client_id";
