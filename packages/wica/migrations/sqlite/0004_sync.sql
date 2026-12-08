CREATE TABLE `sync_changes` (
	`stream` text NOT NULL,
	`position` integer NOT NULL,
	`key` text NOT NULL,
	`value` text,
	PRIMARY KEY(`stream`, `position`)
);
--> statement-breakpoint
CREATE TABLE `sync_entries` (
	`stream` text NOT NULL,
	`key` text NOT NULL,
	`position` integer NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`stream`, `key`)
);
--> statement-breakpoint
CREATE TABLE `sync_streams` (
	`stream` text PRIMARY KEY NOT NULL,
	`head` integer NOT NULL,
	`floor` integer NOT NULL
);
