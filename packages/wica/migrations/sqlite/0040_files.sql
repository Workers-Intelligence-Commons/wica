CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`person` text NOT NULL,
	`conversation_id` text NOT NULL,
	`origin` text NOT NULL,
	`name` text NOT NULL,
	`media_type` text NOT NULL,
	`size` integer NOT NULL,
	`state` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `files_conversation` ON `files` (`conversation_id`);--> statement-breakpoint
CREATE INDEX `files_state` ON `files` (`state`,`id`);