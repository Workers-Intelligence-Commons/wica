CREATE TABLE `skills` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`body` text NOT NULL,
	`owner_key` text NOT NULL,
	`visibility_key` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `skills_owner_name` ON `skills` (`owner_key`,`name`);--> statement-breakpoint
CREATE INDEX `skills_visibility` ON `skills` (`visibility_key`);