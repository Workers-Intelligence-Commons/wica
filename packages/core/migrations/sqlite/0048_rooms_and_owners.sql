-- Every room, and foreign keys wherever a row names another (ADR 0082). SQLite adds no foreign key to
-- a table, so each table is made again, filled with what the old one held, and takes its place once
-- every old one is gone, those that name others first.
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_id_person` ON `rooms` (`id`, `person_id`);
--> statement-breakpoint
-- What an object of Cloudflare holds for a person names people and organizations whose rows are in the
-- common database alone: it gets rows of its own, as it does for those to come (ADR 0082).
INSERT INTO `organizations` (id, name, created_at)
SELECT DISTINCT organization_id, '', CAST(strftime('%s', 'now') AS integer) * 1000 FROM `conversations`
WHERE organization_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `people`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `people` (id, name, created_at)
SELECT person, 'Someone', CAST(strftime('%s', 'now') AS integer) * 1000 FROM (
	SELECT owner AS person FROM `conversations`
	UNION SELECT person_id FROM `agent_person_settings`
	UNION SELECT person_id FROM `seen_marks`
	UNION SELECT person_id FROM `agent_held_notifications`
) AS named WHERE NOT EXISTS (SELECT 1 FROM `people`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- A guest is a row of the people like anyone, with the identity of a guest (ADR 0083).
INSERT INTO `people` (id, name, created_at)
SELECT 'guest:' || id, 'Guest', created_at FROM `guests` WHERE true
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `identities` (provider, subject, person_id, linked_at)
SELECT 'guest', substr(id, 7), id, created_at FROM `people` WHERE id LIKE 'guest:%'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE `guest_counts` SET `key` = 'person:' || `key` WHERE `key` LIKE 'guest:%';
--> statement-breakpoint
-- A conversation whose person is gone is nobody's, and nothing leads to it any more.
INSERT INTO `rooms` (id, person_id)
SELECT id, owner FROM `conversations` WHERE owner IN (SELECT id FROM `people`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- On Cloudflare the conversations are in each person's object, so the common database learns the rooms
-- from what names them, and whose each one is from that object where nothing here says it.
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT o.`conversation_id`, CASE WHEN o.`person` IN (SELECT id FROM `people`) THEN o.`person` END FROM `files` o
WHERE true AND o.`conversation_id` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN o.`caller` LIKE 'agent:%' THEN substr(o.`caller`, 7) WHEN o.`caller` LIKE 'check:%' THEN substr(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', '')), 1, length(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', ''))) - 1) END, CASE WHEN o.`person` IN (SELECT id FROM `people`) THEN o.`person` END FROM `service_calls` o
WHERE true AND CASE WHEN o.`caller` LIKE 'agent:%' THEN substr(o.`caller`, 7) WHEN o.`caller` LIKE 'check:%' THEN substr(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', '')), 1, length(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', ''))) - 1) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT o.`conversation_id`, CASE WHEN o.`owner` IN (SELECT id FROM `people`) THEN o.`owner` END FROM `machine_background_calls` o
WHERE true AND o.`conversation_id` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END, CASE WHEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT id FROM `people`) THEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END END FROM `quota_usage` o
WHERE true AND CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END, CASE WHEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT id FROM `people`) THEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END END FROM `quota_caps` o
WHERE true AND CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END, CASE WHEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT id FROM `people`) THEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END END FROM `quota_wake_limits` o
WHERE true AND CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END, CASE WHEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT id FROM `people`) THEN CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END END FROM `quota_wakes` o
WHERE true AND CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT o.`conversation_id`, CAST(NULL AS text) FROM `machine_tasks` o
WHERE true AND o.`conversation_id` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END, CAST(NULL AS text) FROM `notes` o
WHERE true AND CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT o.`reader`, CAST(NULL AS text) FROM `note_reads` o
WHERE true AND o.`reader` IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO `rooms` (id, person_id)
SELECT DISTINCT CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END, CAST(NULL AS text) FROM `note_reads` o
WHERE true AND CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM `conversations`)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE `new_conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`organization_id` text,
	`agent` text,
	`parent_id` text,
	`place` text,
	`title` text NOT NULL,
	`instructions` text NOT NULL,
	`model` text,
	`reasoning` text,
	`tool_mode` text NOT NULL,
	`stopped` integer NOT NULL,
	`webhook_token` text,
	`rewrites` integer DEFAULT 0 NOT NULL,
	`branch` integer DEFAULT 0 NOT NULL,
	`branches` text,
	`earlier` text,
	`connectors` text,
	`machines` text,
	`skills` text,
	`models` text,
	`temporary_grants` text,
	`rules` text,
	`tools_changed` integer DEFAULT false NOT NULL,
	`folder` text,
	`favorite` integer DEFAULT false NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`memory` text NOT NULL,
	`queue_seq` integer NOT NULL,
	`claim_holder` text,
	`claim_until` integer,
	`stop_requested` integer NOT NULL,
	`stop_by` text,
	`deleted_at` integer,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_id`) REFERENCES `new_conversations`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`id`, `owner`) REFERENCES `rooms`(`id`, `person_id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_conversations` (`id`, `owner`, `organization_id`, `agent`, `parent_id`, `place`, `title`, `instructions`, `model`, `reasoning`, `tool_mode`, `stopped`, `webhook_token`, `rewrites`, `branch`, `branches`, `earlier`, `connectors`, `machines`, `skills`, `models`, `temporary_grants`, `rules`, `tools_changed`, `folder`, `favorite`, `hidden`, `created_at`, `memory`, `queue_seq`, `claim_holder`, `claim_until`, `stop_requested`, `stop_by`, `deleted_at`)
SELECT o.`id`,
	o.`owner`,
	CASE WHEN o.`organization_id` IN (SELECT `id` FROM `organizations`) THEN o.`organization_id` END,
	o.`agent`,
	CASE WHEN o.`parent_id` IN (SELECT `id` FROM `conversations`) THEN o.`parent_id` END,
	o.`place`,
	o.`title`,
	o.`instructions`,
	o.`model`,
	o.`reasoning`,
	o.`tool_mode`,
	o.`stopped`,
	o.`webhook_token`,
	o.`rewrites`,
	o.`branch`,
	o.`branches`,
	o.`earlier`,
	o.`connectors`,
	o.`machines`,
	o.`skills`,
	o.`models`,
	o.`temporary_grants`,
	o.`rules`,
	o.`tools_changed`,
	o.`folder`,
	o.`favorite`,
	o.`hidden`,
	o.`created_at`,
	o.`memory`,
	o.`queue_seq`,
	o.`claim_holder`,
	o.`claim_until`,
	o.`stop_requested`,
	o.`stop_by`,
	o.`deleted_at`
FROM `conversations` o
WHERE EXISTS (SELECT 1 FROM `rooms` r WHERE r.id = o.`id` AND r.person_id = o.`owner`);
--> statement-breakpoint
CREATE TABLE `new_agent_checks` (
	`agent_id` text NOT NULL,
	`id` text NOT NULL,
	`note` text NOT NULL,
	`script` text NOT NULL,
	`every_ms` integer NOT NULL,
	`next_at` integer,
	`trust` text NOT NULL,
	`remembered` text,
	`failures` integer NOT NULL,
	`last` text,
	`run` text,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`cancelled_at` integer,
	PRIMARY KEY(`agent_id`, `id`),
	FOREIGN KEY (`agent_id`) REFERENCES `new_conversations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_checks` (`agent_id`, `id`, `note`, `script`, `every_ms`, `next_at`, `trust`, `remembered`, `failures`, `last`, `run`, `version`, `created_at`, `cancelled_at`)
SELECT o.`agent_id`,
	o.`id`,
	o.`note`,
	o.`script`,
	o.`every_ms`,
	o.`next_at`,
	o.`trust`,
	o.`remembered`,
	o.`failures`,
	o.`last`,
	o.`run`,
	o.`version`,
	o.`created_at`,
	o.`cancelled_at`
FROM `agent_checks` o
WHERE o.`agent_id` IN (SELECT `id` FROM `new_conversations`);
--> statement-breakpoint
CREATE TABLE `new_agent_embeddings` (
	`conversation_id` text NOT NULL,
	`room_id` text NOT NULL,
	`item_id` text NOT NULL,
	`vector` text NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`conversation_id`, `item_id`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_embeddings` (`conversation_id`, `room_id`, `item_id`, `vector`, `source`)
SELECT o.`conversation_id`,
	CASE WHEN o.`conversation_id` LIKE '%~%' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) <> '' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) NOT GLOB '*[^0-9]*' THEN substr(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', '')), 1, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) - 1) ELSE o.`conversation_id` END,
	o.`item_id`,
	o.`vector`,
	o.`source`
FROM `agent_embeddings` o
WHERE CASE WHEN o.`conversation_id` LIKE '%~%' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) <> '' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) NOT GLOB '*[^0-9]*' THEN substr(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', '')), 1, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) - 1) ELSE o.`conversation_id` END IN (SELECT `id` FROM `rooms`);
--> statement-breakpoint
CREATE TABLE `new_agent_held_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`title` text NOT NULL,
	`text` text NOT NULL,
	`urgency` text NOT NULL,
	`about` text NOT NULL,
	`who` text NOT NULL,
	`path` text NOT NULL,
	`until` integer NOT NULL,
	`sent_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `new_conversations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_held_notifications` (`id`, `person_id`, `agent_id`, `title`, `text`, `urgency`, `about`, `who`, `path`, `until`, `sent_at`)
SELECT o.`id`,
	o.`person_id`,
	o.`agent_id`,
	o.`title`,
	o.`text`,
	o.`urgency`,
	o.`about`,
	o.`who`,
	o.`path`,
	o.`until`,
	o.`sent_at`
FROM `agent_held_notifications` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`)
	AND o.`agent_id` IN (SELECT `id` FROM `new_conversations`);
--> statement-breakpoint
CREATE TABLE `new_agent_journals` (
	`conversation_id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`last_id` text NOT NULL,
	`count` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_journals` (`conversation_id`, `room_id`, `last_id`, `count`)
SELECT o.`conversation_id`,
	CASE WHEN o.`conversation_id` LIKE '%~%' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) <> '' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) NOT GLOB '*[^0-9]*' THEN substr(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', '')), 1, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) - 1) ELSE o.`conversation_id` END,
	o.`last_id`,
	o.`count`
FROM `agent_journals` o
WHERE CASE WHEN o.`conversation_id` LIKE '%~%' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) <> '' AND substr(o.`conversation_id`, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) + 1) NOT GLOB '*[^0-9]*' THEN substr(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', '')), 1, length(rtrim(o.`conversation_id`, replace(o.`conversation_id`, '~', ''))) - 1) ELSE o.`conversation_id` END IN (SELECT `id` FROM `rooms`);
--> statement-breakpoint
CREATE TABLE `new_agent_person_settings` (
	`person_id` text PRIMARY KEY NOT NULL,
	`notifications` text,
	`rules` text,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_person_settings` (`person_id`, `notifications`, `rules`)
SELECT o.`person_id`,
	o.`notifications`,
	o.`rules`
FROM `agent_person_settings` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_agent_queue` (
	`agent_id` text NOT NULL,
	`seq` integer NOT NULL,
	`key` text,
	`wake` text NOT NULL,
	`queued_at` integer NOT NULL,
	PRIMARY KEY(`agent_id`, `seq`),
	FOREIGN KEY (`agent_id`) REFERENCES `new_conversations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_queue` (`agent_id`, `seq`, `key`, `wake`, `queued_at`)
SELECT o.`agent_id`,
	o.`seq`,
	o.`key`,
	o.`wake`,
	o.`queued_at`
FROM `agent_queue` o
WHERE o.`agent_id` IN (SELECT `id` FROM `new_conversations`);
--> statement-breakpoint
CREATE TABLE `new_agent_timers` (
	`agent_id` text NOT NULL,
	`id` text NOT NULL,
	`set_by` text NOT NULL,
	`note` text NOT NULL,
	`next_at` integer NOT NULL,
	`every_ms` integer,
	`moved_from` integer,
	`cancelled_at` integer,
	PRIMARY KEY(`agent_id`, `id`),
	FOREIGN KEY (`agent_id`) REFERENCES `new_conversations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_agent_timers` (`agent_id`, `id`, `set_by`, `note`, `next_at`, `every_ms`, `moved_from`, `cancelled_at`)
SELECT o.`agent_id`,
	o.`id`,
	o.`set_by`,
	o.`note`,
	o.`next_at`,
	o.`every_ms`,
	o.`moved_from`,
	o.`cancelled_at`
FROM `agent_timers` o
WHERE o.`agent_id` IN (SELECT `id` FROM `new_conversations`);
--> statement-breakpoint
CREATE TABLE `new_machines` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`suite` text NOT NULL,
	`public_key` text NOT NULL,
	`description` text,
	`created_at` integer NOT NULL,
	`last_seen_at` integer,
	`boot_id` text,
	`visibility` text DEFAULT 'private' NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_machines` (`id`, `owner`, `name`, `suite`, `public_key`, `description`, `created_at`, `last_seen_at`, `boot_id`, `visibility`)
SELECT o.`id`,
	o.`owner`,
	o.`name`,
	o.`suite`,
	o.`public_key`,
	o.`description`,
	o.`created_at`,
	o.`last_seen_at`,
	o.`boot_id`,
	o.`visibility`
FROM `machines` o
WHERE o.`owner` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_connectors` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`catalog_id` text,
	`through_machine` integer NOT NULL,
	`machine_id` text,
	`owner_person_id` text,
	`owner_organization_id` text,
	`visibility_key` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`machine_id`) REFERENCES `new_machines`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `connectors_one_owner` CHECK("owner_person_id" is null or "owner_organization_id" is null)
);
--> statement-breakpoint
INSERT INTO `new_connectors` (`id`, `name`, `url`, `catalog_id`, `through_machine`, `machine_id`, `owner_person_id`, `owner_organization_id`, `visibility_key`, `created_by`, `created_at`, `updated_at`)
SELECT o.`id`,
	o.`name`,
	o.`url`,
	o.`catalog_id`,
	CASE WHEN o.`machine_id` IS NULL THEN 0 ELSE 1 END,
	CASE WHEN o.`machine_id` IN (SELECT `id` FROM `new_machines`) THEN o.`machine_id` END,
	CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END,
	CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END,
	o.`visibility_key`,
	CASE WHEN o.`created_by` IN (SELECT `id` FROM `people`) THEN o.`created_by` END,
	o.`created_at`,
	o.`updated_at`
FROM `connectors` o
WHERE (CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_connector_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`connector_id` text NOT NULL,
	`label` text NOT NULL,
	`auth` text NOT NULL,
	`status` text NOT NULL,
	`client_token_url` text,
	`client_id` text,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`connector_id`) REFERENCES `new_connectors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_connector_accounts` (`id`, `connector_id`, `label`, `auth`, `status`, `client_token_url`, `client_id`, `created_by`, `created_at`, `updated_at`)
SELECT o.`id`,
	o.`connector_id`,
	o.`label`,
	o.`auth`,
	o.`status`,
	o.`client_token_url`,
	o.`client_id`,
	CASE WHEN o.`created_by` IN (SELECT `id` FROM `people`) THEN o.`created_by` END,
	o.`created_at`,
	o.`updated_at`
FROM `connector_accounts` o
WHERE o.`connector_id` IN (SELECT `id` FROM `new_connectors`);
--> statement-breakpoint
CREATE TABLE `new_connector_sign_ins` (
	`state` text PRIMARY KEY NOT NULL,
	`connector_id` text NOT NULL,
	`account_id` text NOT NULL,
	`person_id` text NOT NULL,
	`verifier` text NOT NULL,
	`redirect_url` text NOT NULL,
	`server_url` text NOT NULL,
	`client_id` text NOT NULL,
	`discovery` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`connector_id`) REFERENCES `new_connectors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `new_connector_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_connector_sign_ins` (`state`, `connector_id`, `account_id`, `person_id`, `verifier`, `redirect_url`, `server_url`, `client_id`, `discovery`, `created_at`, `expires_at`)
SELECT o.`state`,
	o.`connector_id`,
	o.`account_id`,
	o.`person_id`,
	o.`verifier`,
	o.`redirect_url`,
	o.`server_url`,
	o.`client_id`,
	o.`discovery`,
	o.`created_at`,
	o.`expires_at`
FROM `connector_sign_ins` o
WHERE o.`connector_id` IN (SELECT `id` FROM `new_connectors`)
	AND o.`account_id` IN (SELECT `id` FROM `new_connector_accounts`)
	AND o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_consent_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`person_id` text NOT NULL,
	`consent_id` text NOT NULL,
	`version` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_consent_events` (`id`, `person_id`, `consent_id`, `version`, `at`)
SELECT o.`id`,
	o.`person_id`,
	o.`consent_id`,
	o.`version`,
	o.`at`
FROM `consent_events` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_directory_group_members` (
	`group_id` text NOT NULL,
	`person_id` text NOT NULL,
	PRIMARY KEY(`group_id`, `person_id`),
	FOREIGN KEY (`group_id`) REFERENCES `directory_groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_directory_group_members` (`group_id`, `person_id`)
SELECT o.`group_id`,
	o.`person_id`
FROM `directory_group_members` o
WHERE o.`group_id` IN (SELECT `id` FROM `directory_groups`)
	AND o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_earlier_programs` (
	`person_id` text NOT NULL,
	`api_key_id` text,
	`oauth_client_id` text,
	`name` text NOT NULL,
	`rights` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`api_key_id`) REFERENCES `api_keys`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`oauth_client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_earlier_programs` (`person_id`, `api_key_id`, `oauth_client_id`, `name`, `rights`)
SELECT o.`person_id`,
	CASE WHEN o.`program` LIKE 'key:%' THEN substr(o.`program`, 5) END,
	CASE WHEN o.`program` LIKE 'client:%' THEN substr(o.`program`, 8) END,
	o.`name`,
	o.`rights`
FROM `earlier_programs` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`)
	AND (CASE WHEN o.`program` LIKE 'key:%' THEN substr(o.`program`, 5) END IS NULL OR CASE WHEN o.`program` LIKE 'key:%' THEN substr(o.`program`, 5) END IN (SELECT `id` FROM `api_keys`))
	AND (CASE WHEN o.`program` LIKE 'client:%' THEN substr(o.`program`, 8) END IS NULL OR CASE WHEN o.`program` LIKE 'client:%' THEN substr(o.`program`, 8) END IN (SELECT `id` FROM `oauth_clients`));
--> statement-breakpoint
CREATE TABLE `new_files` (
	`id` text PRIMARY KEY NOT NULL,
	`person` text,
	`conversation_id` text,
	`origin` text NOT NULL,
	`name` text NOT NULL,
	`media_type` text NOT NULL,
	`size` integer NOT NULL,
	`state` text NOT NULL,
	`place` text DEFAULT 'here' NOT NULL,
	`copy` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`person`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`conversation_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_files` (`id`, `person`, `conversation_id`, `origin`, `name`, `media_type`, `size`, `state`, `place`, `copy`, `created_at`)
SELECT o.`id`,
	CASE WHEN o.`person` IN (SELECT `id` FROM `people`) THEN o.`person` END,
	CASE WHEN o.`conversation_id` IN (SELECT `id` FROM `rooms`) THEN o.`conversation_id` END,
	o.`origin`,
	o.`name`,
	o.`media_type`,
	o.`size`,
	o.`state`,
	o.`place`,
	o.`copy`,
	o.`created_at`
FROM `files` o;
--> statement-breakpoint
CREATE TABLE `new_guests` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`secret_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`active_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_guests` (`id`, `person_id`, `secret_hash`, `created_at`, `active_at`)
SELECT o.`id`,
	'guest:' || o.`id`,
	o.`secret_hash`,
	o.`created_at`,
	o.`active_at`
FROM `guests` o
WHERE 'guest:' || o.`id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_instance_admins` (
	`person_id` text PRIMARY KEY NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_instance_admins` (`person_id`)
SELECT o.`person_id`
FROM `instance_admins` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_machine_background_calls` (
	`conversation_id` text NOT NULL,
	`call_id` text NOT NULL,
	`owner` text NOT NULL,
	`tool` text NOT NULL,
	`input` text NOT NULL,
	`deadline` integer NOT NULL,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	`holder` text,
	`held_until` integer,
	PRIMARY KEY(`conversation_id`, `call_id`),
	FOREIGN KEY (`conversation_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_machine_background_calls` (`conversation_id`, `call_id`, `owner`, `tool`, `input`, `deadline`, `created_at`, `sent_at`, `holder`, `held_until`)
SELECT o.`conversation_id`,
	o.`call_id`,
	o.`owner`,
	o.`tool`,
	o.`input`,
	o.`deadline`,
	o.`created_at`,
	o.`sent_at`,
	o.`holder`,
	o.`held_until`
FROM `machine_background_calls` o
WHERE o.`conversation_id` IN (SELECT `id` FROM `rooms`)
	AND o.`owner` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_machine_endpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_machine_endpoints` (`id`, `owner`, `name`, `url`, `created_at`)
SELECT o.`id`,
	o.`owner`,
	o.`name`,
	o.`url`,
	o.`created_at`
FROM `machine_endpoints` o
WHERE o.`owner` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_machine_local_servers` (
	`owner` text NOT NULL,
	`name` text NOT NULL,
	`command` text NOT NULL,
	`args` text NOT NULL,
	PRIMARY KEY(`owner`, `name`),
	FOREIGN KEY (`owner`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_machine_local_servers` (`owner`, `name`, `command`, `args`)
SELECT o.`owner`,
	o.`name`,
	o.`command`,
	o.`args`
FROM `machine_local_servers` o
WHERE o.`owner` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_machine_pairings` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`secret_hash` text NOT NULL,
	`name` text NOT NULL,
	`suite` text NOT NULL,
	`public_key` text NOT NULL,
	`description` text,
	`callback` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`machine_id` text,
	FOREIGN KEY (`machine_id`) REFERENCES `new_machines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_machine_pairings` (`id`, `code`, `secret_hash`, `name`, `suite`, `public_key`, `description`, `callback`, `created_at`, `expires_at`, `machine_id`)
SELECT o.`id`,
	o.`code`,
	o.`secret_hash`,
	o.`name`,
	o.`suite`,
	o.`public_key`,
	o.`description`,
	o.`callback`,
	o.`created_at`,
	o.`expires_at`,
	o.`machine_id`
FROM `machine_pairings` o
WHERE (o.`machine_id` IS NULL OR o.`machine_id` IN (SELECT `id` FROM `new_machines`));
--> statement-breakpoint
CREATE TABLE `new_machine_tasks` (
	`machine_id` text NOT NULL,
	`task_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`boot_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`machine_id`, `task_id`),
	FOREIGN KEY (`machine_id`) REFERENCES `new_machines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`conversation_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_machine_tasks` (`machine_id`, `task_id`, `conversation_id`, `boot_id`, `created_at`)
SELECT o.`machine_id`,
	o.`task_id`,
	o.`conversation_id`,
	o.`boot_id`,
	o.`created_at`
FROM `machine_tasks` o
WHERE o.`machine_id` IN (SELECT `id` FROM `new_machines`)
	AND o.`conversation_id` IN (SELECT `id` FROM `rooms`);
--> statement-breakpoint
CREATE TABLE `new_memberships` (
	`organization_id` text NOT NULL,
	`person_id` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`organization_id`, `person_id`),
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_memberships` (`organization_id`, `person_id`, `role`)
SELECT o.`organization_id`,
	o.`person_id`,
	o.`role`
FROM `memberships` o
WHERE o.`organization_id` IN (SELECT `id` FROM `organizations`)
	AND o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_model_defaults` (
	`owner_person_id` text,
	`owner_organization_id` text,
	`model` text NOT NULL,
	`reasoning` text,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_model_defaults` (`owner_person_id`, `owner_organization_id`, `model`, `reasoning`)
SELECT CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END,
	CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END,
	o.`model`,
	o.`reasoning`
FROM `model_defaults` o
WHERE (CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_model_servers` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_person_id` text,
	`owner_organization_id` text,
	`name` text NOT NULL,
	`base_url` text NOT NULL,
	`api` text NOT NULL,
	`through_machine` integer NOT NULL,
	`machine_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`machine_id`) REFERENCES `new_machines`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_model_servers` (`id`, `owner_person_id`, `owner_organization_id`, `name`, `base_url`, `api`, `through_machine`, `machine_id`, `created_at`)
SELECT o.`id`,
	CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END,
	CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END,
	o.`name`,
	o.`base_url`,
	o.`api`,
	CASE WHEN o.`machine_id` IS NULL THEN 0 ELSE 1 END,
	CASE WHEN o.`machine_id` IN (SELECT `id` FROM `new_machines`) THEN o.`machine_id` END,
	o.`created_at`
FROM `model_servers` o
WHERE (CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_model_sign_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_person_id` text,
	`owner_organization_id` text,
	`provider` text NOT NULL,
	`person_id` text NOT NULL,
	`waiting` integer NOT NULL,
	`answer` text,
	`ended` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_model_sign_ins` (`id`, `owner_person_id`, `owner_organization_id`, `provider`, `person_id`, `waiting`, `answer`, `ended`, `created_at`, `expires_at`)
SELECT o.`id`,
	CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END,
	CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END,
	o.`provider`,
	o.`person_id`,
	o.`waiting`,
	o.`answer`,
	o.`ended`,
	o.`created_at`,
	o.`expires_at`
FROM `model_sign_ins` o
WHERE (CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IN (SELECT `id` FROM `organizations`))
	AND o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_model_warnings` (
	`owner_person_id` text,
	`owner_organization_id` text,
	`provider` text NOT NULL,
	`warned_at` integer NOT NULL,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_model_warnings` (`owner_person_id`, `owner_organization_id`, `provider`, `warned_at`)
SELECT CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END,
	CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END,
	o.`provider`,
	o.`warned_at`
FROM `model_warnings` o
WHERE (CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_note_reads` (
	`reader` text NOT NULL,
	`room_id` text,
	`person_id` text,
	`organization_id` text,
	`path` text NOT NULL,
	`version` integer NOT NULL,
	FOREIGN KEY (`reader`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_note_reads` (`reader`, `room_id`, `person_id`, `organization_id`, `path`, `version`)
SELECT o.`reader`,
	CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END,
	CASE WHEN o.`root_key` LIKE 'person:%' THEN substr(o.`root_key`, 8) END,
	CASE WHEN o.`root_key` LIKE 'organization:%' THEN substr(o.`root_key`, 14) END,
	o.`path`,
	o.`version`
FROM `note_reads` o
WHERE o.`reader` IN (SELECT `id` FROM `rooms`)
	AND (CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END IS NULL OR CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END IN (SELECT `id` FROM `rooms`))
	AND (CASE WHEN o.`root_key` LIKE 'person:%' THEN substr(o.`root_key`, 8) END IS NULL OR CASE WHEN o.`root_key` LIKE 'person:%' THEN substr(o.`root_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`root_key` LIKE 'organization:%' THEN substr(o.`root_key`, 14) END IS NULL OR CASE WHEN o.`root_key` LIKE 'organization:%' THEN substr(o.`root_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_notes` (
	`room_id` text,
	`person_id` text,
	`organization_id` text,
	`path` text NOT NULL,
	`text` text NOT NULL,
	`links` text NOT NULL,
	`version` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_notes` (`room_id`, `person_id`, `organization_id`, `path`, `text`, `links`, `version`, `updated_at`)
SELECT CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END,
	CASE WHEN o.`root_key` LIKE 'person:%' THEN substr(o.`root_key`, 8) END,
	CASE WHEN o.`root_key` LIKE 'organization:%' THEN substr(o.`root_key`, 14) END,
	o.`path`,
	o.`text`,
	o.`links`,
	o.`version`,
	o.`updated_at`
FROM `notes` o
WHERE (CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END IS NULL OR CASE WHEN o.`root_key` LIKE 'agent:%' THEN substr(o.`root_key`, 7) END IN (SELECT `id` FROM `rooms`))
	AND (CASE WHEN o.`root_key` LIKE 'person:%' THEN substr(o.`root_key`, 8) END IS NULL OR CASE WHEN o.`root_key` LIKE 'person:%' THEN substr(o.`root_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`root_key` LIKE 'organization:%' THEN substr(o.`root_key`, 14) END IS NULL OR CASE WHEN o.`root_key` LIKE 'organization:%' THEN substr(o.`root_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_quota_caps` (
	`organization_id` text,
	`person_id` text,
	`agent_id` text,
	`kind` text NOT NULL,
	`value` real NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_quota_caps` (`organization_id`, `person_id`, `agent_id`, `kind`, `value`)
SELECT CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END,
	o.`kind`,
	o.`value`
FROM `quota_caps` o
WHERE (CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IN (SELECT `id` FROM `organizations`))
	AND (CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IN (SELECT `id` FROM `rooms`));
--> statement-breakpoint
CREATE TABLE `new_quota_usage` (
	`organization_id` text,
	`person_id` text,
	`agent_id` text,
	`period_start` integer NOT NULL,
	`amount` real NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_quota_usage` (`organization_id`, `person_id`, `agent_id`, `period_start`, `amount`)
SELECT CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END,
	o.`period_start`,
	o.`amount`
FROM `quota_usage` o
WHERE (CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IN (SELECT `id` FROM `organizations`))
	AND (CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IN (SELECT `id` FROM `rooms`));
--> statement-breakpoint
CREATE TABLE `new_quota_wake_limits` (
	`organization_id` text,
	`person_id` text,
	`agent_id` text,
	`daily` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_quota_wake_limits` (`organization_id`, `person_id`, `agent_id`, `daily`)
SELECT CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END,
	o.`daily`
FROM `quota_wake_limits` o
WHERE (CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IN (SELECT `id` FROM `organizations`))
	AND (CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IN (SELECT `id` FROM `rooms`));
--> statement-breakpoint
CREATE TABLE `new_quota_wakes` (
	`organization_id` text,
	`person_id` text,
	`agent_id` text,
	`day` integer NOT NULL,
	`count` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_quota_wakes` (`organization_id`, `person_id`, `agent_id`, `day`, `count`)
SELECT CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END,
	CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END,
	o.`day`,
	o.`count`
FROM `quota_wakes` o
WHERE (CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/organization:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/organization:') + 14), 1, instr(substr(o.`node`, instr(o.`node`, '/organization:') + 14) || '/', '/') - 1) END IN (SELECT `id` FROM `organizations`))
	AND (CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/person:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/person:') + 8), 1, instr(substr(o.`node`, instr(o.`node`, '/person:') + 8) || '/', '/') - 1) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IS NULL OR CASE WHEN instr(o.`node`, '/agent:') > 0 THEN substr(substr(o.`node`, instr(o.`node`, '/agent:') + 7), 1, instr(substr(o.`node`, instr(o.`node`, '/agent:') + 7) || '/', '/') - 1) END IN (SELECT `id` FROM `rooms`));
--> statement-breakpoint
CREATE TABLE `new_secrets` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_person_id` text,
	`owner_organization_id` text,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`nonce` text NOT NULL,
	`ciphertext` text NOT NULL,
	`wrapped_key` text NOT NULL,
	`master_key_id` text NOT NULL,
	`version` integer NOT NULL,
	`refresh_claim` text,
	`refresh_claimed_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_secrets` (`id`, `owner_person_id`, `owner_organization_id`, `name`, `kind`, `nonce`, `ciphertext`, `wrapped_key`, `master_key_id`, `version`, `refresh_claim`, `refresh_claimed_until`, `created_at`, `updated_at`)
SELECT o.`id`,
	CASE WHEN o.`owner_kind` = 'person' THEN o.`owner_id` END,
	CASE WHEN o.`owner_kind` = 'organization' THEN o.`owner_id` END,
	o.`name`,
	o.`kind`,
	o.`nonce`,
	o.`ciphertext`,
	o.`wrapped_key`,
	o.`master_key_id`,
	o.`version`,
	o.`refresh_claim`,
	o.`refresh_claimed_until`,
	o.`created_at`,
	o.`updated_at`
FROM `secrets` o
WHERE (CASE WHEN o.`owner_kind` = 'person' THEN o.`owner_id` END IS NULL OR CASE WHEN o.`owner_kind` = 'person' THEN o.`owner_id` END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_kind` = 'organization' THEN o.`owner_id` END IS NULL OR CASE WHEN o.`owner_kind` = 'organization' THEN o.`owner_id` END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_seen_marks` (
	`person_id` text NOT NULL,
	`room_id` text NOT NULL,
	`journal` text NOT NULL,
	`up_to` integer NOT NULL,
	`alone` text NOT NULL,
	PRIMARY KEY(`person_id`, `journal`),
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_seen_marks` (`person_id`, `room_id`, `journal`, `up_to`, `alone`)
SELECT o.`person_id`,
	CASE WHEN o.`journal` LIKE '%~%' AND substr(o.`journal`, length(rtrim(o.`journal`, replace(o.`journal`, '~', ''))) + 1) <> '' AND substr(o.`journal`, length(rtrim(o.`journal`, replace(o.`journal`, '~', ''))) + 1) NOT GLOB '*[^0-9]*' THEN substr(rtrim(o.`journal`, replace(o.`journal`, '~', '')), 1, length(rtrim(o.`journal`, replace(o.`journal`, '~', ''))) - 1) ELSE o.`journal` END,
	o.`journal`,
	o.`up_to`,
	o.`alone`
FROM `seen_marks` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`)
	AND CASE WHEN o.`journal` LIKE '%~%' AND substr(o.`journal`, length(rtrim(o.`journal`, replace(o.`journal`, '~', ''))) + 1) <> '' AND substr(o.`journal`, length(rtrim(o.`journal`, replace(o.`journal`, '~', ''))) + 1) NOT GLOB '*[^0-9]*' THEN substr(rtrim(o.`journal`, replace(o.`journal`, '~', '')), 1, length(rtrim(o.`journal`, replace(o.`journal`, '~', ''))) - 1) ELSE o.`journal` END IN (SELECT `id` FROM `rooms`);
--> statement-breakpoint
CREATE TABLE `new_service_calls` (
	`agent_id` text,
	`check_id` text,
	`api_key_id` text,
	`oauth_client_id` text,
	`call_id` text NOT NULL,
	`person` text NOT NULL,
	`rights` text,
	`service` text NOT NULL,
	`input` text NOT NULL,
	`status` text NOT NULL,
	`wait` text,
	`state` text,
	`joint` integer DEFAULT false NOT NULL,
	`reason` text,
	`result` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`api_key_id`) REFERENCES `api_keys`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`oauth_client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_service_calls` (`agent_id`, `check_id`, `api_key_id`, `oauth_client_id`, `call_id`, `person`, `rights`, `service`, `input`, `status`, `wait`, `state`, `joint`, `reason`, `result`, `created_at`, `updated_at`)
SELECT CASE WHEN o.`caller` LIKE 'agent:%' THEN substr(o.`caller`, 7) WHEN o.`caller` LIKE 'check:%' THEN substr(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', '')), 1, length(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', ''))) - 1) END,
	CASE WHEN o.`caller` LIKE 'check:%' THEN substr(substr(o.`caller`, 7), length(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', ''))) + 1) END,
	CASE WHEN o.`caller` LIKE 'program:%' AND substr(o.`caller`, length('program:' || o.`person` || ':') + 1) LIKE 'key:%' THEN substr(substr(o.`caller`, length('program:' || o.`person` || ':') + 1), 5) END,
	CASE WHEN o.`caller` LIKE 'program:%' AND substr(o.`caller`, length('program:' || o.`person` || ':') + 1) LIKE 'client:%' THEN substr(substr(o.`caller`, length('program:' || o.`person` || ':') + 1), 8) END,
	o.`call_id`,
	o.`person`,
	o.`rights`,
	o.`service`,
	o.`input`,
	o.`status`,
	o.`wait`,
	o.`state`,
	o.`joint`,
	o.`reason`,
	o.`result`,
	o.`created_at`,
	o.`updated_at`
FROM `service_calls` o
WHERE (CASE WHEN o.`caller` LIKE 'agent:%' THEN substr(o.`caller`, 7) WHEN o.`caller` LIKE 'check:%' THEN substr(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', '')), 1, length(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', ''))) - 1) END IS NULL OR CASE WHEN o.`caller` LIKE 'agent:%' THEN substr(o.`caller`, 7) WHEN o.`caller` LIKE 'check:%' THEN substr(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', '')), 1, length(rtrim(substr(o.`caller`, 7), replace(substr(o.`caller`, 7), ':', ''))) - 1) END IN (SELECT `id` FROM `rooms`))
	AND (CASE WHEN o.`caller` LIKE 'program:%' AND substr(o.`caller`, length('program:' || o.`person` || ':') + 1) LIKE 'key:%' THEN substr(substr(o.`caller`, length('program:' || o.`person` || ':') + 1), 5) END IS NULL OR CASE WHEN o.`caller` LIKE 'program:%' AND substr(o.`caller`, length('program:' || o.`person` || ':') + 1) LIKE 'key:%' THEN substr(substr(o.`caller`, length('program:' || o.`person` || ':') + 1), 5) END IN (SELECT `id` FROM `api_keys`))
	AND (CASE WHEN o.`caller` LIKE 'program:%' AND substr(o.`caller`, length('program:' || o.`person` || ':') + 1) LIKE 'client:%' THEN substr(substr(o.`caller`, length('program:' || o.`person` || ':') + 1), 8) END IS NULL OR CASE WHEN o.`caller` LIKE 'program:%' AND substr(o.`caller`, length('program:' || o.`person` || ':') + 1) LIKE 'client:%' THEN substr(substr(o.`caller`, length('program:' || o.`person` || ':') + 1), 8) END IN (SELECT `id` FROM `oauth_clients`))
	AND o.`person` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`signed_in_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`passkey_id` text,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`passkey_id`) REFERENCES `passkeys`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_sessions` (`token_hash`, `person_id`, `signed_in_at`, `expires_at`, `passkey_id`)
SELECT o.`token_hash`,
	o.`person_id`,
	o.`signed_in_at`,
	o.`expires_at`,
	CASE WHEN o.`passkey_id` IN (SELECT `id` FROM `passkeys`) THEN o.`passkey_id` END
FROM `sessions` o
WHERE o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
CREATE TABLE `new_setup_tokens` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`used_at` integer,
	`used_by` text,
	FOREIGN KEY (`used_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_setup_tokens` (`token_hash`, `created_at`, `used_at`, `used_by`)
SELECT o.`token_hash`,
	o.`created_at`,
	o.`used_at`,
	CASE WHEN o.`used_by` IN (SELECT `id` FROM `people`) THEN o.`used_by` END
FROM `setup_tokens` o;
--> statement-breakpoint
CREATE TABLE `new_shelf_things` (
	`id` text PRIMARY KEY NOT NULL,
	`room` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`folder` text,
	`source` text,
	`file_id` text,
	`media_type` text,
	`size` integer,
	`revision` integer NOT NULL,
	`version` integer NOT NULL,
	`by` text NOT NULL,
	`excerpt` text NOT NULL,
	`body` text,
	`data` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`taken_at` integer,
	`opened_at` integer,
	FOREIGN KEY (`room`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder`) REFERENCES `new_shelf_things`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_shelf_things` (`id`, `room`, `kind`, `name`, `folder`, `source`, `file_id`, `media_type`, `size`, `revision`, `version`, `by`, `excerpt`, `body`, `data`, `created_at`, `updated_at`, `taken_at`, `opened_at`)
SELECT o.`id`,
	o.`room`,
	o.`kind`,
	o.`name`,
	CASE WHEN o.`folder` IN (SELECT `id` FROM `shelf_things`) THEN o.`folder` END,
	o.`source`,
	o.`file_id`,
	o.`media_type`,
	o.`size`,
	o.`revision`,
	o.`version`,
	o.`by`,
	o.`excerpt`,
	o.`body`,
	o.`data`,
	o.`created_at`,
	o.`updated_at`,
	o.`taken_at`,
	o.`opened_at`
FROM `shelf_things` o
WHERE o.`room` IN (SELECT `id` FROM `rooms`);
--> statement-breakpoint
CREATE TABLE `new_shelf_saves` (
	`thing` text NOT NULL,
	`action` text NOT NULL,
	PRIMARY KEY(`thing`, `action`),
	FOREIGN KEY (`thing`) REFERENCES `new_shelf_things`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_shelf_saves` (`thing`, `action`)
SELECT o.`thing`,
	o.`action`
FROM `shelf_saves` o
WHERE o.`thing` IN (SELECT `id` FROM `new_shelf_things`);
--> statement-breakpoint
CREATE TABLE `new_shelf_versions` (
	`thing` text NOT NULL,
	`version` integer NOT NULL,
	`text` text NOT NULL,
	`by` text NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`thing`, `version`),
	FOREIGN KEY (`thing`) REFERENCES `new_shelf_things`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_shelf_versions` (`thing`, `version`, `text`, `by`, `at`)
SELECT o.`thing`,
	o.`version`,
	o.`text`,
	o.`by`,
	o.`at`
FROM `shelf_versions` o
WHERE o.`thing` IN (SELECT `id` FROM `new_shelf_things`);
--> statement-breakpoint
CREATE TABLE `new_sign_up_invitations` (
	`email` text PRIMARY KEY NOT NULL,
	`invited_by` text,
	`invited_at` integer NOT NULL,
	FOREIGN KEY (`invited_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `new_sign_up_invitations` (`email`, `invited_by`, `invited_at`)
SELECT o.`email`,
	CASE WHEN o.`invited_by` IN (SELECT `id` FROM `people`) THEN o.`invited_by` END,
	o.`invited_at`
FROM `sign_up_invitations` o;
--> statement-breakpoint
CREATE TABLE `new_skills` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`body` text NOT NULL,
	`owner_person_id` text,
	`owner_organization_id` text,
	`visibility_key` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT `skills_one_owner` CHECK("owner_person_id" is null or "owner_organization_id" is null)
);
--> statement-breakpoint
INSERT INTO `new_skills` (`id`, `name`, `description`, `body`, `owner_person_id`, `owner_organization_id`, `visibility_key`, `created_by`, `created_at`, `updated_at`)
SELECT o.`id`,
	o.`name`,
	o.`description`,
	o.`body`,
	CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END,
	CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END,
	o.`visibility_key`,
	CASE WHEN o.`created_by` IN (SELECT `id` FROM `people`) THEN o.`created_by` END,
	o.`created_at`,
	o.`updated_at`
FROM `skills` o
WHERE (CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'person:%' THEN substr(o.`owner_key`, 8) END IN (SELECT `id` FROM `people`))
	AND (CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IS NULL OR CASE WHEN o.`owner_key` LIKE 'organization:%' THEN substr(o.`owner_key`, 14) END IN (SELECT `id` FROM `organizations`));
--> statement-breakpoint
CREATE TABLE `new_temporary_roles` (
	`organization_id` text,
	`person_id` text NOT NULL,
	`role` text NOT NULL,
	`until` integer NOT NULL,
	`set_at` integer NOT NULL,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `new_temporary_roles` (`organization_id`, `person_id`, `role`, `until`, `set_at`)
SELECT nullif(o.`organization_id`, ''),
	o.`person_id`,
	o.`role`,
	o.`until`,
	o.`set_at`
FROM `temporary_roles` o
WHERE (nullif(o.`organization_id`, '') IS NULL OR nullif(o.`organization_id`, '') IN (SELECT `id` FROM `organizations`))
	AND o.`person_id` IN (SELECT `id` FROM `people`);
--> statement-breakpoint
DROP TABLE `temporary_roles`;
--> statement-breakpoint
DROP TABLE `skills`;
--> statement-breakpoint
DROP TABLE `sign_up_invitations`;
--> statement-breakpoint
DROP TABLE `shelf_versions`;
--> statement-breakpoint
DROP TABLE `shelf_saves`;
--> statement-breakpoint
DROP TABLE `shelf_things`;
--> statement-breakpoint
DROP TABLE `setup_tokens`;
--> statement-breakpoint
DROP TABLE `sessions`;
--> statement-breakpoint
DROP TABLE `service_calls`;
--> statement-breakpoint
DROP TABLE `seen_marks`;
--> statement-breakpoint
DROP TABLE `secrets`;
--> statement-breakpoint
DROP TABLE `quota_wakes`;
--> statement-breakpoint
DROP TABLE `quota_wake_limits`;
--> statement-breakpoint
DROP TABLE `quota_usage`;
--> statement-breakpoint
DROP TABLE `quota_caps`;
--> statement-breakpoint
DROP TABLE `notes`;
--> statement-breakpoint
DROP TABLE `note_reads`;
--> statement-breakpoint
DROP TABLE `model_warnings`;
--> statement-breakpoint
DROP TABLE `model_sign_ins`;
--> statement-breakpoint
DROP TABLE `model_servers`;
--> statement-breakpoint
DROP TABLE `model_defaults`;
--> statement-breakpoint
DROP TABLE `memberships`;
--> statement-breakpoint
DROP TABLE `machine_tasks`;
--> statement-breakpoint
DROP TABLE `machine_pairings`;
--> statement-breakpoint
DROP TABLE `machine_local_servers`;
--> statement-breakpoint
DROP TABLE `machine_endpoints`;
--> statement-breakpoint
DROP TABLE `machine_background_calls`;
--> statement-breakpoint
DROP TABLE `instance_admins`;
--> statement-breakpoint
DROP TABLE `guests`;
--> statement-breakpoint
DROP TABLE `files`;
--> statement-breakpoint
DROP TABLE `earlier_programs`;
--> statement-breakpoint
DROP TABLE `directory_group_members`;
--> statement-breakpoint
DROP TABLE `consent_events`;
--> statement-breakpoint
DROP TABLE `connector_sign_ins`;
--> statement-breakpoint
DROP TABLE `connector_accounts`;
--> statement-breakpoint
DROP TABLE `connectors`;
--> statement-breakpoint
DROP TABLE `machines`;
--> statement-breakpoint
DROP TABLE `agent_timers`;
--> statement-breakpoint
DROP TABLE `agent_queue`;
--> statement-breakpoint
DROP TABLE `agent_person_settings`;
--> statement-breakpoint
DROP TABLE `agent_journals`;
--> statement-breakpoint
DROP TABLE `agent_held_notifications`;
--> statement-breakpoint
DROP TABLE `agent_embeddings`;
--> statement-breakpoint
DROP TABLE `agent_checks`;
--> statement-breakpoint
DROP TABLE `conversations`;
--> statement-breakpoint
ALTER TABLE `new_conversations` RENAME TO `conversations`;
--> statement-breakpoint
ALTER TABLE `new_agent_checks` RENAME TO `agent_checks`;
--> statement-breakpoint
ALTER TABLE `new_agent_embeddings` RENAME TO `agent_embeddings`;
--> statement-breakpoint
ALTER TABLE `new_agent_held_notifications` RENAME TO `agent_held_notifications`;
--> statement-breakpoint
ALTER TABLE `new_agent_journals` RENAME TO `agent_journals`;
--> statement-breakpoint
ALTER TABLE `new_agent_person_settings` RENAME TO `agent_person_settings`;
--> statement-breakpoint
ALTER TABLE `new_agent_queue` RENAME TO `agent_queue`;
--> statement-breakpoint
ALTER TABLE `new_agent_timers` RENAME TO `agent_timers`;
--> statement-breakpoint
ALTER TABLE `new_machines` RENAME TO `machines`;
--> statement-breakpoint
ALTER TABLE `new_connectors` RENAME TO `connectors`;
--> statement-breakpoint
ALTER TABLE `new_connector_accounts` RENAME TO `connector_accounts`;
--> statement-breakpoint
ALTER TABLE `new_connector_sign_ins` RENAME TO `connector_sign_ins`;
--> statement-breakpoint
ALTER TABLE `new_consent_events` RENAME TO `consent_events`;
--> statement-breakpoint
ALTER TABLE `new_directory_group_members` RENAME TO `directory_group_members`;
--> statement-breakpoint
ALTER TABLE `new_earlier_programs` RENAME TO `earlier_programs`;
--> statement-breakpoint
ALTER TABLE `new_files` RENAME TO `files`;
--> statement-breakpoint
ALTER TABLE `new_guests` RENAME TO `guests`;
--> statement-breakpoint
ALTER TABLE `new_instance_admins` RENAME TO `instance_admins`;
--> statement-breakpoint
ALTER TABLE `new_machine_background_calls` RENAME TO `machine_background_calls`;
--> statement-breakpoint
ALTER TABLE `new_machine_endpoints` RENAME TO `machine_endpoints`;
--> statement-breakpoint
ALTER TABLE `new_machine_local_servers` RENAME TO `machine_local_servers`;
--> statement-breakpoint
ALTER TABLE `new_machine_pairings` RENAME TO `machine_pairings`;
--> statement-breakpoint
ALTER TABLE `new_machine_tasks` RENAME TO `machine_tasks`;
--> statement-breakpoint
ALTER TABLE `new_memberships` RENAME TO `memberships`;
--> statement-breakpoint
ALTER TABLE `new_model_defaults` RENAME TO `model_defaults`;
--> statement-breakpoint
ALTER TABLE `new_model_servers` RENAME TO `model_servers`;
--> statement-breakpoint
ALTER TABLE `new_model_sign_ins` RENAME TO `model_sign_ins`;
--> statement-breakpoint
ALTER TABLE `new_model_warnings` RENAME TO `model_warnings`;
--> statement-breakpoint
ALTER TABLE `new_note_reads` RENAME TO `note_reads`;
--> statement-breakpoint
ALTER TABLE `new_notes` RENAME TO `notes`;
--> statement-breakpoint
ALTER TABLE `new_quota_caps` RENAME TO `quota_caps`;
--> statement-breakpoint
ALTER TABLE `new_quota_usage` RENAME TO `quota_usage`;
--> statement-breakpoint
ALTER TABLE `new_quota_wake_limits` RENAME TO `quota_wake_limits`;
--> statement-breakpoint
ALTER TABLE `new_quota_wakes` RENAME TO `quota_wakes`;
--> statement-breakpoint
ALTER TABLE `new_secrets` RENAME TO `secrets`;
--> statement-breakpoint
ALTER TABLE `new_seen_marks` RENAME TO `seen_marks`;
--> statement-breakpoint
ALTER TABLE `new_service_calls` RENAME TO `service_calls`;
--> statement-breakpoint
ALTER TABLE `new_sessions` RENAME TO `sessions`;
--> statement-breakpoint
ALTER TABLE `new_setup_tokens` RENAME TO `setup_tokens`;
--> statement-breakpoint
ALTER TABLE `new_shelf_things` RENAME TO `shelf_things`;
--> statement-breakpoint
ALTER TABLE `new_shelf_saves` RENAME TO `shelf_saves`;
--> statement-breakpoint
ALTER TABLE `new_shelf_versions` RENAME TO `shelf_versions`;
--> statement-breakpoint
ALTER TABLE `new_sign_up_invitations` RENAME TO `sign_up_invitations`;
--> statement-breakpoint
ALTER TABLE `new_skills` RENAME TO `skills`;
--> statement-breakpoint
ALTER TABLE `new_temporary_roles` RENAME TO `temporary_roles`;
--> statement-breakpoint
CREATE INDEX `conversations_owner_agent` ON `conversations` (`owner`, `agent`);
--> statement-breakpoint
CREATE INDEX `conversations_parent` ON `conversations` (`parent_id`);
--> statement-breakpoint
CREATE INDEX `conversations_deleted` ON `conversations` (`deleted_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `conversations_webhook_token` ON `conversations` (`webhook_token`);
--> statement-breakpoint
CREATE INDEX `agent_checks_next` ON `agent_checks` (`next_at`);
--> statement-breakpoint
CREATE INDEX `agent_embeddings_room` ON `agent_embeddings` (`room_id`);
--> statement-breakpoint
CREATE INDEX `agent_held_notifications_until` ON `agent_held_notifications` (`until`);
--> statement-breakpoint
CREATE INDEX `agent_held_notifications_person` ON `agent_held_notifications` (`person_id`);
--> statement-breakpoint
CREATE INDEX `agent_journals_room` ON `agent_journals` (`room_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_queue_key` ON `agent_queue` (`agent_id`, `key`);
--> statement-breakpoint
CREATE INDEX `agent_timers_next` ON `agent_timers` (`next_at`);
--> statement-breakpoint
CREATE INDEX `machines_owner` ON `machines` (`owner`);
--> statement-breakpoint
CREATE INDEX `machines_visibility` ON `machines` (`visibility`);
--> statement-breakpoint
CREATE UNIQUE INDEX `connectors_owner_name` ON `connectors` (coalesce("owner_person_id", ''), coalesce("owner_organization_id", ''), `name`);
--> statement-breakpoint
CREATE INDEX `connectors_owner_person` ON `connectors` (`owner_person_id`);
--> statement-breakpoint
CREATE INDEX `connectors_owner_organization` ON `connectors` (`owner_organization_id`);
--> statement-breakpoint
CREATE INDEX `connectors_visibility` ON `connectors` (`visibility_key`);
--> statement-breakpoint
CREATE UNIQUE INDEX `connector_accounts_connector_label` ON `connector_accounts` (`connector_id`, `label`);
--> statement-breakpoint
CREATE UNIQUE INDEX `earlier_programs_program` ON `earlier_programs` (`person_id`, `api_key_id`, `oauth_client_id`);
--> statement-breakpoint
CREATE INDEX `files_conversation` ON `files` (`conversation_id`);
--> statement-breakpoint
CREATE INDEX `files_state` ON `files` (`state`, `id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `guests_person_id_unique` ON `guests` (`person_id`);
--> statement-breakpoint
CREATE INDEX `machine_endpoints_owner` ON `machine_endpoints` (`owner`);
--> statement-breakpoint
CREATE UNIQUE INDEX `machine_pairings_code` ON `machine_pairings` (`code`);
--> statement-breakpoint
CREATE UNIQUE INDEX `model_defaults_one` ON `model_defaults` (coalesce("owner_person_id", ''), coalesce("owner_organization_id", ''));
--> statement-breakpoint
CREATE UNIQUE INDEX `model_warnings_one` ON `model_warnings` (coalesce("owner_person_id", ''), coalesce("owner_organization_id", ''), `provider`);
--> statement-breakpoint
CREATE UNIQUE INDEX `note_reads_one` ON `note_reads` (`reader`, coalesce("room_id", ''), coalesce("person_id", ''), coalesce("organization_id", ''), `path`);
--> statement-breakpoint
CREATE INDEX `note_reads_room` ON `note_reads` (`room_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `notes_one` ON `notes` (coalesce("room_id", ''), coalesce("person_id", ''), coalesce("organization_id", ''), `path`);
--> statement-breakpoint
CREATE INDEX `notes_room` ON `notes` (`room_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `quota_caps_node` ON `quota_caps` (coalesce("organization_id", ''), coalesce("person_id", ''), coalesce("agent_id", ''));
--> statement-breakpoint
CREATE UNIQUE INDEX `quota_usage_node` ON `quota_usage` (coalesce("organization_id", ''), coalesce("person_id", ''), coalesce("agent_id", ''), `period_start`);
--> statement-breakpoint
CREATE INDEX `quota_usage_person` ON `quota_usage` (`person_id`);
--> statement-breakpoint
CREATE INDEX `quota_usage_agent` ON `quota_usage` (`agent_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `quota_wake_limits_node` ON `quota_wake_limits` (coalesce("organization_id", ''), coalesce("person_id", ''), coalesce("agent_id", ''));
--> statement-breakpoint
CREATE UNIQUE INDEX `quota_wakes_node` ON `quota_wakes` (coalesce("organization_id", ''), coalesce("person_id", ''), coalesce("agent_id", ''), `day`);
--> statement-breakpoint
CREATE INDEX `seen_marks_room` ON `seen_marks` (`room_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `service_calls_one` ON `service_calls` (coalesce("agent_id", ''), coalesce("check_id", ''), coalesce("api_key_id", ''), coalesce("oauth_client_id", ''), `person`, `call_id`);
--> statement-breakpoint
CREATE INDEX `service_calls_agent` ON `service_calls` (`agent_id`);
--> statement-breakpoint
CREATE INDEX `service_calls_person_status` ON `service_calls` (`person`, `status`);
--> statement-breakpoint
CREATE INDEX `sessions_person` ON `sessions` (`person_id`);
--> statement-breakpoint
CREATE INDEX `shelf_things_room` ON `shelf_things` (`room`);
--> statement-breakpoint
CREATE INDEX `shelf_things_taken` ON `shelf_things` (`taken_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `shelf_things_source` ON `shelf_things` (`room`, `source`);
--> statement-breakpoint
CREATE UNIQUE INDEX `skills_owner_name` ON `skills` (coalesce("owner_person_id", ''), coalesce("owner_organization_id", ''), `name`);
--> statement-breakpoint
CREATE INDEX `skills_owner_person` ON `skills` (`owner_person_id`);
--> statement-breakpoint
CREATE INDEX `skills_owner_organization` ON `skills` (`owner_organization_id`);
--> statement-breakpoint
CREATE INDEX `skills_visibility` ON `skills` (`visibility_key`);
--> statement-breakpoint
CREATE UNIQUE INDEX `temporary_roles_one` ON `temporary_roles` (coalesce("organization_id", ''), `person_id`, `until`);
