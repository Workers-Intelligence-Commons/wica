CREATE TABLE `gifts` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`room_id` text NOT NULL,
	`made_by` text NOT NULL,
	`parts` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`made_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gifts_token_unique` ON `gifts` (`token`);--> statement-breakpoint
CREATE INDEX `gifts_room` ON `gifts` (`room_id`);--> statement-breakpoint
CREATE INDEX `gifts_made_by` ON `gifts` (`made_by`);--> statement-breakpoint
ALTER TABLE `conversations` ADD `look` text;