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
CREATE UNIQUE INDEX `bank_access_one` ON `bank_access` (`bank_id`, coalesce("person_id", ''), coalesce("organization_id", ''), `given_by`, coalesce("link_id", ''));--> statement-breakpoint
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
CREATE TABLE `room_payers` (
	`room_id` text PRIMARY KEY NOT NULL,
	`bank_id` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bank_id`) REFERENCES `banks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `room_payers_bank` ON `room_payers` (`bank_id`);--> statement-breakpoint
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
CREATE UNIQUE INDEX `model_prices_one` ON `model_prices` (coalesce("owner_person_id", ''), coalesce("owner_organization_id", ''), `model`);--> statement-breakpoint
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
ALTER TABLE `agent_access` ADD `by_bank` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_access` ADD `bank_id` text REFERENCES `banks`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `by_bank` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `bank_id` text REFERENCES `banks`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `links` ADD `by_bank` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `links` ADD `bank_id` text REFERENCES `banks`(`id`) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `contact_request_shares` ADD `by_bank` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `contact_request_shares` ADD `bank_id` text REFERENCES `banks`(`id`) ON DELETE set null;--> statement-breakpoint
-- A model set before this without its prices was given a dollar for each of them (ADR 0088).
UPDATE `settings` SET `value` = json_remove(`value`, '$.prices') WHERE `name` = 'model' AND json_extract(`value`, '$.prices.input') = 1 AND json_extract(`value`, '$.prices.output') = 1 AND json_extract(`value`, '$.prices.cacheRead') = 1 AND json_extract(`value`, '$.prices.cacheWrite') = 1;
