-- ADR 0027 and 0029: a conversation in the trash names when it went in, and a guest when it last
-- wrote, so that Wica erases each one after 30 days.
ALTER TABLE `conversations` ADD `deleted_at` integer;--> statement-breakpoint
CREATE INDEX `conversations_deleted` ON `conversations` (`deleted_at`);--> statement-breakpoint
ALTER TABLE `guests` ADD `active_at` integer;