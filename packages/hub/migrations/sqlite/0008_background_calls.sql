CREATE TABLE `machine_background_calls` (
	`conversation_id` text NOT NULL,
	`call_id` text NOT NULL,
	`owner` text NOT NULL,
	`tool` text NOT NULL,
	`input` text NOT NULL,
	`deadline` integer NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	PRIMARY KEY(`conversation_id`, `call_id`)
);
