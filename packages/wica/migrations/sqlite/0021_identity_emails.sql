ALTER TABLE `identities` ADD `email` text;--> statement-breakpoint
CREATE INDEX `identities_email` ON `identities` (`email`);