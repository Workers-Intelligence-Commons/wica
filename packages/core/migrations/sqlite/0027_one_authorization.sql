CREATE TABLE `permission_rules` (
	`level` text PRIMARY KEY NOT NULL,
	`rules` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `setup_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`used_at` integer,
	`used_by` text
);
--> statement-breakpoint
ALTER TABLE `conversations` ADD `machines` text;--> statement-breakpoint
ALTER TABLE `conversations` ADD `skills` text;--> statement-breakpoint
ALTER TABLE `conversations` ADD `models` text;--> statement-breakpoint
ALTER TABLE `conversations` ADD `rules` text;--> statement-breakpoint
INSERT INTO `people` (`id`, `name`, `created_at`) SELECT 'guest:' || `id`, 'Guest', `created_at` FROM `guests` WHERE ('guest:' || `id`) NOT IN (SELECT `id` FROM `people`);
