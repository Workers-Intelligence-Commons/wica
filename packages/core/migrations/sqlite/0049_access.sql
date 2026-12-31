-- Who each thing is shared with, in a table for each kind of thing (ADR 0082).
CREATE TABLE `agent_access` (
	`agent_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "agent_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "agent_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_access_one` ON `agent_access` ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `agent_access_person` ON `agent_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `agent_access_organization` ON `agent_access` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `channel_access` (
	`channel_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "channel_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "channel_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channel_access_one` ON `channel_access` ("channel_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `channel_access_person` ON `channel_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `channel_access_organization` ON `channel_access` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `connector_access` (
	`connector_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`connector_id`) REFERENCES `connectors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "connector_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "connector_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connector_access_one` ON `connector_access` ("connector_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `connector_access_person` ON `connector_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `connector_access_organization` ON `connector_access` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `machine_access` (
	`machine_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`machine_id`) REFERENCES `machines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "machine_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "machine_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `machine_access_one` ON `machine_access` ("machine_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `machine_access_person` ON `machine_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `machine_access_organization` ON `machine_access` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `model_access` (
	`connection_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `model_connections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "model_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "model_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `model_access_one` ON `model_access` ("connection_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `model_access_person` ON `model_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `model_access_organization` ON `model_access` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `model_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_person_id` text,
	`owner_organization_id` text,
	`provider` text NOT NULL,
	`server_id` text,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`server_id`) REFERENCES `model_servers`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "model_connections_one_owner" CHECK("owner_person_id" is null or "owner_organization_id" is null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `model_connections_one` ON `model_connections` (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),`provider`);
--> statement-breakpoint
CREATE TABLE `shelf_folder_access` (
	`folder_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`folder_id`) REFERENCES `shelf_folders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "shelf_folder_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "shelf_folder_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shelf_folder_access_one` ON `shelf_folder_access` ("folder_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `shelf_folder_access_person` ON `shelf_folder_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `shelf_folder_access_organization` ON `shelf_folder_access` (`organization_id`);
--> statement-breakpoint
CREATE TABLE `shelf_folders` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `skill_access` (
	`skill_id` text NOT NULL,
	`person_id` text,
	`organization_id` text,
	`level` text NOT NULL,
	`given_by` text,
	`given_at` integer NOT NULL,
	FOREIGN KEY (`skill_id`) REFERENCES `skills`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`given_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "skill_access_to" CHECK("person_id" is null or "organization_id" is null),
	CONSTRAINT "skill_access_level" CHECK("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `skill_access_one` ON `skill_access` ("skill_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX `skill_access_person` ON `skill_access` (`person_id`);
--> statement-breakpoint
CREATE INDEX `skill_access_organization` ON `skill_access` (`organization_id`);
--> statement-breakpoint
-- What each Connector, skill and machine was shown to becomes who may use it. One shown to an
-- organization that is gone was shown to nobody, and stays so.
INSERT INTO connector_access (connector_id, person_id, organization_id, level, given_by, given_at)
SELECT id, NULL, NULL, 'use', created_by, created_at FROM connectors WHERE visibility_key = 'instance';
--> statement-breakpoint
INSERT INTO connector_access (connector_id, person_id, organization_id, level, given_by, given_at)
SELECT t.id, NULL, o.id, 'use', t.created_by, t.created_at FROM connectors t JOIN organizations o ON t.visibility_key = 'organization:' || o.id;
--> statement-breakpoint
INSERT INTO skill_access (skill_id, person_id, organization_id, level, given_by, given_at)
SELECT id, NULL, NULL, 'use', created_by, created_at FROM skills WHERE visibility_key = 'instance';
--> statement-breakpoint
INSERT INTO skill_access (skill_id, person_id, organization_id, level, given_by, given_at)
SELECT t.id, NULL, o.id, 'use', t.created_by, t.created_at FROM skills t JOIN organizations o ON t.visibility_key = 'organization:' || o.id;
--> statement-breakpoint
INSERT INTO machine_access (machine_id, person_id, organization_id, level, given_by, given_at)
SELECT id, NULL, NULL, 'use', owner, created_at FROM machines WHERE visibility = 'instance';
--> statement-breakpoint
INSERT INTO machine_access (machine_id, person_id, organization_id, level, given_by, given_at)
SELECT t.id, NULL, o.id, 'use', t.owner, t.created_at FROM machines t JOIN organizations o ON t.visibility = 'organization:' || o.id;
--> statement-breakpoint
INSERT INTO model_connections (id, owner_person_id, owner_organization_id, provider, server_id)
SELECT CASE WHEN owner_person_id IS NOT NULL THEN 'person:' || owner_person_id WHEN owner_organization_id IS NOT NULL THEN 'organization:' || owner_organization_id ELSE 'instance' END || '/' || id, owner_person_id, owner_organization_id, id, id FROM model_servers;
--> statement-breakpoint
INSERT INTO model_connections (id, owner_person_id, owner_organization_id, provider, server_id)
SELECT CASE WHEN owner_person_id IS NOT NULL THEN 'person:' || owner_person_id WHEN owner_organization_id IS NOT NULL THEN 'organization:' || owner_organization_id ELSE 'instance' END || '/' || substr(name, 7), owner_person_id, owner_organization_id, substr(name, 7), NULL FROM secrets
WHERE name LIKE 'model:%' AND substr(name, 7) NOT LIKE 'server-%'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DROP INDEX `connectors_visibility`;
--> statement-breakpoint
ALTER TABLE `connectors` DROP COLUMN `visibility_key`;
--> statement-breakpoint
DROP INDEX `machines_visibility`;
--> statement-breakpoint
ALTER TABLE `machines` DROP COLUMN `visibility`;
--> statement-breakpoint
DROP INDEX `skills_visibility`;
--> statement-breakpoint
ALTER TABLE `skills` DROP COLUMN `visibility_key`;
