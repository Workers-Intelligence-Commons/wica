DROP INDEX `agent_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_access_one` ON `agent_access` ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);--> statement-breakpoint
DROP INDEX `channel_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `channel_access_one` ON `channel_access` ("channel_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);--> statement-breakpoint
DROP INDEX `connector_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `connector_access_one` ON `connector_access` ("connector_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);--> statement-breakpoint
DROP INDEX `machine_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `machine_access_one` ON `machine_access` ("machine_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);--> statement-breakpoint
DROP INDEX `model_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `model_access_one` ON `model_access` ("connection_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);--> statement-breakpoint
DROP INDEX `shelf_folder_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `shelf_folder_access_one` ON `shelf_folder_access` ("folder_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);--> statement-breakpoint
DROP INDEX `skill_access_one`;--> statement-breakpoint
CREATE UNIQUE INDEX `skill_access_one` ON `skill_access` ("skill_id",coalesce("person_id", ''),coalesce("organization_id", ''),`given_by`);