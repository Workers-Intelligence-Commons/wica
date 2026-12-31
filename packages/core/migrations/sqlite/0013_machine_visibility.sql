ALTER TABLE `machines` ADD `visibility` text DEFAULT 'private' NOT NULL;--> statement-breakpoint
CREATE INDEX `machines_visibility` ON `machines` (`visibility`);