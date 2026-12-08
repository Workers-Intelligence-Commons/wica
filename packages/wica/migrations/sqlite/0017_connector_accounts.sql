CREATE TABLE `connector_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`connector_id` text NOT NULL,
	`owner_key` text NOT NULL,
	`label` text NOT NULL,
	`auth` text NOT NULL,
	`status` text NOT NULL,
	`client_token_url` text,
	`client_id` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`connector_id`) REFERENCES `connectors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- ADR 0024: each Connector becomes one account of itself. The account takes the Connector's id, so
-- the credential kept under `connector:<id>` stays its own, and its name as label, so its tools
-- keep their names.
INSERT INTO `connector_accounts`("id", "connector_id", "owner_key", "label", "auth", "status", "client_token_url", "client_id", "created_by", "created_at", "updated_at") SELECT "id", "id", "owner_key", "name", "auth", "status", "client_token_url", "client_id", "created_by", "created_at", "updated_at" FROM `connectors`;--> statement-breakpoint
CREATE UNIQUE INDEX `connector_accounts_owner_label` ON `connector_accounts` (`owner_key`,`label`);--> statement-breakpoint
CREATE INDEX `connector_accounts_connector` ON `connector_accounts` (`connector_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_connector_sign_ins` (
	`state` text PRIMARY KEY NOT NULL,
	`connector_id` text NOT NULL,
	`account_id` text NOT NULL,
	`person_id` text NOT NULL,
	`verifier` text NOT NULL,
	`redirect_url` text NOT NULL,
	`server_url` text NOT NULL,
	`client_id` text NOT NULL,
	`discovery` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `connector_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- A sign-in in progress signs in the account its Connector became.
INSERT INTO `__new_connector_sign_ins`("state", "connector_id", "account_id", "person_id", "verifier", "redirect_url", "server_url", "client_id", "discovery", "created_at", "expires_at") SELECT "state", "connector_id", "connector_id", "person_id", "verifier", "redirect_url", "server_url", "client_id", "discovery", "created_at", "expires_at" FROM `connector_sign_ins`;--> statement-breakpoint
DROP TABLE `connector_sign_ins`;--> statement-breakpoint
ALTER TABLE `__new_connector_sign_ins` RENAME TO `connector_sign_ins`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `connectors` ADD `catalog_id` text;--> statement-breakpoint
ALTER TABLE `connectors` DROP COLUMN `auth`;--> statement-breakpoint
ALTER TABLE `connectors` DROP COLUMN `status`;--> statement-breakpoint
ALTER TABLE `connectors` DROP COLUMN `client_token_url`;--> statement-breakpoint
ALTER TABLE `connectors` DROP COLUMN `client_id`;
