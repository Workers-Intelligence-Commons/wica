CREATE TABLE `consent_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`person_id` text NOT NULL,
	`consent_id` text NOT NULL,
	`kind` text NOT NULL,
	`version` text,
	`at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `contributions` (
	`conversation_id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`version` text NOT NULL,
	`contributed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `instance_admins` (
	`person_id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `memberships` (
	`organization_id` text NOT NULL,
	`person_id` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`organization_id`, `person_id`),
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quota_caps` (
	`node` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`value` real NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quota_usage` (
	`node` text NOT NULL,
	`period_start` integer NOT NULL,
	`amount` real NOT NULL,
	PRIMARY KEY(`node`, `period_start`)
);
--> statement-breakpoint
CREATE TABLE `quota_wake_limits` (
	`node` text PRIMARY KEY NOT NULL,
	`daily` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quota_wakes` (
	`node` text NOT NULL,
	`day` integer NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`node`, `day`)
);
