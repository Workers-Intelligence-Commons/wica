CREATE TABLE `shelf_saves` (
	`thing` text NOT NULL,
	`action` text NOT NULL,
	PRIMARY KEY(`thing`, `action`),
	FOREIGN KEY (`thing`) REFERENCES `shelf_things`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `shelf_things` (
	`id` text PRIMARY KEY NOT NULL,
	`room` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`folder` text,
	`source` text,
	`file_id` text,
	`media_type` text,
	`size` integer,
	`revision` integer NOT NULL,
	`version` integer NOT NULL,
	`by` text NOT NULL,
	`excerpt` text NOT NULL,
	`body` text,
	`data` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`taken_at` integer,
	`opened_at` integer
);
--> statement-breakpoint
CREATE INDEX `shelf_things_room` ON `shelf_things` (`room`);--> statement-breakpoint
CREATE INDEX `shelf_things_taken` ON `shelf_things` (`taken_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `shelf_things_source` ON `shelf_things` (`room`,`source`);--> statement-breakpoint
CREATE TABLE `shelf_versions` (
	`thing` text NOT NULL,
	`version` integer NOT NULL,
	`text` text NOT NULL,
	`by` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`thing`, `version`),
	FOREIGN KEY (`thing`) REFERENCES `shelf_things`(`id`) ON UPDATE no action ON DELETE cascade
);
