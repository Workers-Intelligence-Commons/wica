CREATE TABLE `connector_sign_ins` (
	`state` text PRIMARY KEY NOT NULL,
	`connector_id` text NOT NULL,
	`person_id` text NOT NULL,
	`verifier` text NOT NULL,
	`redirect_url` text NOT NULL,
	`client_id` text NOT NULL,
	`discovery` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`connector_id`) REFERENCES `connectors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `connectors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`owner_key` text NOT NULL,
	`visibility_key` text NOT NULL,
	`auth` text NOT NULL,
	`status` text NOT NULL,
	`client_token_url` text,
	`client_id` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connectors_owner_name` ON `connectors` (`owner_key`,`name`);--> statement-breakpoint
CREATE INDEX `connectors_visibility` ON `connectors` (`visibility_key`);