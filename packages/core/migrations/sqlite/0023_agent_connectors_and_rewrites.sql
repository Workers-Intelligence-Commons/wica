ALTER TABLE `conversations` ADD `rewrites` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `conversations` ADD `connectors` text;--> statement-breakpoint
ALTER TABLE `conversations` ADD `tools_changed` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `conversations` SET `connectors` = '[]' WHERE `agent` IS NOT NULL;