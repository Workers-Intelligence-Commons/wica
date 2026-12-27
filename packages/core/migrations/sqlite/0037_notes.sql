CREATE TABLE `note_reads` (
	`reader` text NOT NULL,
	`root_key` text NOT NULL,
	`path` text NOT NULL,
	`version` integer NOT NULL,
	PRIMARY KEY(`reader`, `root_key`, `path`)
);
--> statement-breakpoint
CREATE TABLE `notes` (
	`root_key` text NOT NULL,
	`path` text NOT NULL,
	`text` text NOT NULL,
	`links` text NOT NULL,
	`version` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`root_key`, `path`)
);
