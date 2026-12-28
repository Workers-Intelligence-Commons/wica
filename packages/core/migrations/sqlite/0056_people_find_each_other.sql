CREATE TABLE `links` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`room_id` text NOT NULL,
	`kind` text NOT NULL,
	`level` text NOT NULL,
	`made_by` text NOT NULL,
	`from_access` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`made_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `links_token_unique` ON `links` (`token`);--> statement-breakpoint
CREATE INDEX `links_room` ON `links` (`room_id`);--> statement-breakpoint
CREATE INDEX `links_made_by` ON `links` (`made_by`);--> statement-breakpoint
CREATE TABLE `blocks` (
	`person_id` text NOT NULL,
	`blocked_id` text NOT NULL,
	`since` integer NOT NULL,
	PRIMARY KEY(`person_id`, `blocked_id`),
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`blocked_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `blocks_blocked` ON `blocks` (`blocked_id`);--> statement-breakpoint
CREATE TABLE `contact_request_shares` (
	`from_id` text NOT NULL,
	`to_id` text NOT NULL,
	`room_id` text NOT NULL,
	`level` text NOT NULL,
	PRIMARY KEY(`from_id`, `to_id`, `room_id`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_id`,`to_id`) REFERENCES `contact_requests`(`from_id`,`to_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contact_request_shares_room` ON `contact_request_shares` (`room_id`);--> statement-breakpoint
CREATE TABLE `contact_requests` (
	`from_id` text NOT NULL,
	`to_id` text NOT NULL,
	`asked_at` integer NOT NULL,
	`refused_at` integer,
	`withdrawn_at` integer,
	PRIMARY KEY(`from_id`, `to_id`),
	FOREIGN KEY (`from_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contact_requests_to` ON `contact_requests` (`to_id`);--> statement-breakpoint
CREATE TABLE `contacts` (
	`person_id` text NOT NULL,
	`other_id` text NOT NULL,
	`since` integer NOT NULL,
	PRIMARY KEY(`person_id`, `other_id`),
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`other_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `contacts_other` ON `contacts` (`other_id`);--> statement-breakpoint
CREATE TABLE `people_here` (
	`person_id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `usernames` (
	`key` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`person_id` text NOT NULL,
	`taken_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usernames_username_unique` ON `usernames` (`username`);--> statement-breakpoint
CREATE INDEX `usernames_person` ON `usernames` (`person_id`);--> statement-breakpoint
DROP INDEX `channel_members_host`;--> statement-breakpoint
ALTER TABLE `channel_members` DROP COLUMN `host`;--> statement-breakpoint
DROP INDEX `agent_access_one`;--> statement-breakpoint
ALTER TABLE `agent_access` ADD `link_id` text REFERENCES links(id) ON DELETE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_access_one` ON `agent_access` ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`,coalesce("link_id", ''));--> statement-breakpoint
DROP INDEX `channel_access_one`;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `link_id` text REFERENCES links(id) ON DELETE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX `channel_access_one` ON `channel_access` ("channel_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`,coalesce("link_id", ''));--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_seen_marks` (
	`person_id` text NOT NULL,
	`room_id` text,
	`journal` text NOT NULL,
	`up_to` integer NOT NULL,
	`alone` text NOT NULL,
	PRIMARY KEY(`person_id`, `journal`),
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_seen_marks`("person_id", "room_id", "journal", "up_to", "alone") SELECT "person_id", "room_id", "journal", "up_to", "alone" FROM `seen_marks`;--> statement-breakpoint
DROP TABLE `seen_marks`;--> statement-breakpoint
ALTER TABLE `__new_seen_marks` RENAME TO `seen_marks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `seen_marks_room` ON `seen_marks` (`room_id`);
