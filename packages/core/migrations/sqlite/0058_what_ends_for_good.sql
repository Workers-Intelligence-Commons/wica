CREATE TABLE `link_removals` (
	`link_id` text NOT NULL,
	`person_id` text NOT NULL,
	PRIMARY KEY(`link_id`, `person_id`),
	FOREIGN KEY (`link_id`) REFERENCES `links`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `link_removals_person` ON `link_removals` (`person_id`);--> statement-breakpoint
CREATE TABLE `former_usernames` (
	`username` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	FOREIGN KEY (`key`) REFERENCES `usernames`(`key`) ON UPDATE no action ON DELETE cascade
);
