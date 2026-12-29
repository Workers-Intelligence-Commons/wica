CREATE TABLE `own_buttons` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`room` text NOT NULL,
	`name` text NOT NULL,
	`text` text NOT NULL,
	`made_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `own_buttons_person` ON `own_buttons` (`person_id`,`made_at`);--> statement-breakpoint
CREATE INDEX `own_buttons_room` ON `own_buttons` (`room`);