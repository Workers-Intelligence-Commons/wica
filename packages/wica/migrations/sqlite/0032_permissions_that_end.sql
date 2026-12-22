CREATE TABLE `temporary_roles` (
	`organization_id` text NOT NULL,
	`person_id` text NOT NULL,
	`role` text NOT NULL,
	`until` integer NOT NULL,
	PRIMARY KEY(`organization_id`, `person_id`)
);
--> statement-breakpoint
ALTER TABLE `conversations` ADD `temporary_grants` text;--> statement-breakpoint
ALTER TABLE `api_keys` ADD `expires_at` integer;--> statement-breakpoint
ALTER TABLE `people` ADD `theme` text;--> statement-breakpoint
ALTER TABLE `service_calls` ADD `rights` text;--> statement-breakpoint
ALTER TABLE `service_calls` ADD `joint` integer DEFAULT false NOT NULL;