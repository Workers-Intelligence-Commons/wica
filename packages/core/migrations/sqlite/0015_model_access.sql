CREATE TABLE `model_sign_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_key` text NOT NULL,
	`provider` text NOT NULL,
	`person_id` text NOT NULL,
	`waiting` integer NOT NULL,
	`answer` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `model_warnings` (
	`owner_key` text NOT NULL,
	`provider` text NOT NULL,
	`warned_at` integer NOT NULL,
	PRIMARY KEY(`owner_key`, `provider`)
);
