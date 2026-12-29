CREATE TABLE `bank_access` (
	`bank_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	`from_access` integer DEFAULT false NOT NULL,
	`link_id` text,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`link_id`) REFERENCES `links`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "bank_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "bank_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_access_one` ON `bank_access` ("bank_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`,coalesce("link_id", ''));--> statement-breakpoint
CREATE INDEX `bank_access_person` ON `bank_access` (`person_id`);--> statement-breakpoint
CREATE INDEX `bank_access_organization` ON `bank_access` (`organization_id`);--> statement-breakpoint
CREATE TABLE `bank_people` (
	`bank_id` text NOT NULL,
	`person_id` text NOT NULL,
	`extra` integer DEFAULT 0 NOT NULL,
	`room_id` text,
	`asked_at` integer,
	PRIMARY KEY(`bank_id`, `person_id`),
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `bank_people_person` ON `bank_people` (`person_id`);--> statement-breakpoint
CREATE INDEX `bank_people_room` ON `bank_people` (`room_id`);--> statement-breakpoint
CREATE TABLE `banks` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`name` text NOT NULL,
	`provider` text NOT NULL,
	`amount` integer NOT NULL,
	`per_person` integer,
	`step` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `banks_person` ON `banks` (`person_id`);--> statement-breakpoint
CREATE TABLE `link_removals` (
	`link_id` text NOT NULL,
	`person_id` text NOT NULL,
	PRIMARY KEY(`link_id`, `person_id`),
	FOREIGN KEY (`link_id`) REFERENCES `links`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `link_removals_person` ON `link_removals` (`person_id`);--> statement-breakpoint
CREATE TABLE `links` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`room_id` text NOT NULL,
	`kind` text NOT NULL,
	`level` text NOT NULL,
	`made_by` text NOT NULL,
	`from_access` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`by_bank` integer DEFAULT false NOT NULL,
	`bank_id` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`made_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `links_token_unique` ON `links` (`token`);--> statement-breakpoint
CREATE INDEX `links_room` ON `links` (`room_id`);--> statement-breakpoint
CREATE INDEX `links_made_by` ON `links` (`made_by`);--> statement-breakpoint
CREATE TABLE `room_payers` (
	`room_id` text PRIMARY KEY NOT NULL,
	`bank_id` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `room_payers_bank` ON `room_payers` (`bank_id`);--> statement-breakpoint
CREATE TABLE `account_requests` (
	`person_id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`asked_at` integer NOT NULL,
	`answer` text,
	`answered_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_requests_email` ON `account_requests` (`email`);--> statement-breakpoint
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
CREATE INDEX `own_buttons_room` ON `own_buttons` (`room`);--> statement-breakpoint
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
	`by_bank` integer DEFAULT false NOT NULL,
	`bank_id` text,
	PRIMARY KEY(`from_id`, `to_id`, `room_id`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE set null,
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
CREATE TABLE `former_usernames` (
	`username` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	FOREIGN KEY (`key`) REFERENCES `usernames`(`key`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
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
CREATE TABLE `model_prices` (
	`owner_person_id` text,
	`owner_organization_id` text,
	`model` text NOT NULL,
	`input` real NOT NULL,
	`output` real NOT NULL,
	`cache_read` real NOT NULL,
	`cache_write` real NOT NULL,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `model_prices_one` ON `model_prices` (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),`model`);--> statement-breakpoint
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
CREATE INDEX `said_messages_room` ON `said_messages` (`room_id`);--> statement-breakpoint
CREATE TABLE `spendings` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`payer_person_id` text,
	`payer_organization_id` text,
	`person_id` text,
	`asked_by` text,
	`room_id` text,
	`budget_id` text,
	`used_for` text NOT NULL,
	`bank_id` text,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`input` integer NOT NULL,
	`output` integer NOT NULL,
	`cache_read` integer NOT NULL,
	`cache_write` integer NOT NULL,
	`seconds` integer DEFAULT 0 NOT NULL,
	`characters` integer DEFAULT 0 NOT NULL,
	`state` text NOT NULL,
	FOREIGN KEY (`payer_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payer_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`asked_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`budget_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `spendings_payer_person` ON `spendings` (`payer_person_id`,`at`);--> statement-breakpoint
CREATE INDEX `spendings_payer_organization` ON `spendings` (`payer_organization_id`,`at`);--> statement-breakpoint
CREATE INDEX `spendings_at` ON `spendings` (`at`);--> statement-breakpoint
CREATE INDEX `spendings_person` ON `spendings` (`person_id`);--> statement-breakpoint
CREATE INDEX `spendings_asked_by` ON `spendings` (`asked_by`);--> statement-breakpoint
CREATE INDEX `spendings_room` ON `spendings` (`room_id`);--> statement-breakpoint
CREATE INDEX `spendings_budget` ON `spendings` (`budget_id`);--> statement-breakpoint
CREATE INDEX `spendings_bank` ON `spendings` (`bank_id`,`person_id`);--> statement-breakpoint
DROP INDEX `channel_members_host`;--> statement-breakpoint
ALTER TABLE `channel_members` DROP COLUMN `host`;--> statement-breakpoint
DROP INDEX `agent_access_one`;--> statement-breakpoint
ALTER TABLE `agent_access` ADD `link_id` text REFERENCES links(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `agent_access` ADD `by_bank` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_access` ADD `bank_id` text REFERENCES banks(id) ON DELETE set null;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_access_one` ON `agent_access` ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`,coalesce("link_id", ''));--> statement-breakpoint
DROP INDEX `channel_access_one`;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `link_id` text REFERENCES links(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `by_bank` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `bank_id` text REFERENCES banks(id) ON DELETE set null;--> statement-breakpoint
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
CREATE INDEX `seen_marks_room` ON `seen_marks` (`room_id`);--> statement-breakpoint
ALTER TABLE `conversations` ADD `sheet` text;--> statement-breakpoint
ALTER TABLE `people` ADD `language` text;--> statement-breakpoint
ALTER TABLE `people` ADD `system_language` text;--> statement-breakpoint
ALTER TABLE `people` ADD `text_size` text;--> statement-breakpoint
ALTER TABLE `machine_background_calls` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `machine_tasks` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `notes` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `service_calls` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `shelf_things` ADD `asked_by` text;