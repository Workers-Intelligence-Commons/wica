ALTER TABLE `connector_sign_ins` ADD `server_url` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `machine_background_calls` ADD `holder` text;--> statement-breakpoint
ALTER TABLE `machine_background_calls` ADD `held_until` integer;