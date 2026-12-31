ALTER TABLE `agent_access` ADD `from_access` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `channel_access` ADD `from_access` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `connector_access` ADD `from_access` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `machine_access` ADD `from_access` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `model_access` ADD `from_access` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `shelf_folder_access` ADD `from_access` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `skill_access` ADD `from_access` integer DEFAULT false NOT NULL;