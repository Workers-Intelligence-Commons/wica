CREATE TABLE `instance_settings` (
	`name` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`changed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sign_up_invitations` (
	`email` text PRIMARY KEY NOT NULL,
	`invited_by` text NOT NULL,
	`invited_at` integer NOT NULL
);
--> statement-breakpoint
-- An instance that already has people keeps the open sign-up it had before the setting (ADR 0036).
INSERT INTO `instance_settings` (`name`, `value`, `changed_at`) SELECT 'sign_up', 'open', CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE EXISTS (SELECT 1 FROM `people`);
