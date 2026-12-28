ALTER TABLE `machine_background_calls` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `machine_tasks` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `notes` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `service_calls` ADD `asked_by` text;--> statement-breakpoint
ALTER TABLE `shelf_things` ADD `asked_by` text;