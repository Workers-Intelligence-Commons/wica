CREATE TABLE `agent_checks` (
	`agent_id` text NOT NULL,
	`id` text NOT NULL,
	`note` text NOT NULL,
	`script` text NOT NULL,
	`every_ms` integer NOT NULL,
	`next_at` integer,
	`trust` text NOT NULL,
	`remembered` text,
	`failures` integer NOT NULL,
	`last` text,
	`run` text,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`cancelled_at` integer,
	PRIMARY KEY(`agent_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `agent_checks_next` ON `agent_checks` (`next_at`);--> statement-breakpoint
ALTER TABLE `agent_timers` ADD `moved_from` integer;--> statement-breakpoint
ALTER TABLE `agent_timers` ADD `cancelled_at` integer;