-- What waited for the end of quiet hours does not say what it is about: nothing could take it back.
DELETE FROM `agent_held_notifications`;--> statement-breakpoint
ALTER TABLE `agent_held_notifications` ADD `about` text NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_held_notifications` ADD `who` text NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_held_notifications` ADD `path` text NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_held_notifications` ADD `sent_at` integer;--> statement-breakpoint
CREATE INDEX `agent_held_notifications_person` ON `agent_held_notifications` (`person_id`);