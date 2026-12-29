CREATE TABLE `said_journals` (
	`journal` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`up_to` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `said_journals_room` ON `said_journals` (`room_id`);--> statement-breakpoint
CREATE TABLE `said_messages` (
	`journal` text NOT NULL,
	`item` text NOT NULL,
	`room_id` text NOT NULL,
	`at` text NOT NULL,
	`author` text NOT NULL,
	`sender` text,
	`words` text NOT NULL,
	`folded` text NOT NULL,
	PRIMARY KEY(`journal`, `item`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `said_messages_room` ON `said_messages` (`room_id`);