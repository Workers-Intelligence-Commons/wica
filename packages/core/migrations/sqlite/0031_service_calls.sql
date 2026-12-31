CREATE TABLE `service_calls` (
	`caller` text NOT NULL,
	`call_id` text NOT NULL,
	`person` text NOT NULL,
	`service` text NOT NULL,
	`input` text NOT NULL,
	`status` text NOT NULL,
	`wait` text,
	`state` text,
	`reason` text,
	`result` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`caller`, `call_id`)
);
--> statement-breakpoint
CREATE INDEX `service_calls_person_status` ON `service_calls` (`person`,`status`);