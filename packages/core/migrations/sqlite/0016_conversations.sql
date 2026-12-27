-- ADR 0023: the conversation is the stored unit, with an agent or none. The agents table becomes
-- the conversations table: a loose thread becomes a conversation without agent, the name becomes
-- the title, a branch names where it comes from, and the promotion of a thread is gone.
CREATE TABLE `conversations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`organization_id` text,
	`agent` text,
	`parent_id` text,
	`title` text NOT NULL,
	`instructions` text NOT NULL,
	`model` text,
	`tool_mode` text NOT NULL,
	`stopped` integer NOT NULL,
	`webhook_token` text,
	`branched_from` text,
	`branched_at` text,
	`created_at` integer NOT NULL,
	`memory` text NOT NULL,
	`queue_seq` integer NOT NULL,
	`claim_holder` text,
	`claim_until` integer,
	`stop_requested` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `conversations` (`id`, `owner`, `organization_id`, `agent`, `parent_id`, `title`, `instructions`, `model`, `tool_mode`, `stopped`, `webhook_token`, `branched_from`, `branched_at`, `created_at`, `memory`, `queue_seq`, `claim_holder`, `claim_until`, `stop_requested`)
SELECT `id`, `owner`, `organization_id`, CASE `kind` WHEN 'thread' THEN NULL ELSE `kind` END, `parent_id`, `name`, `instructions`, `model`, `tool_mode`, `stopped`, `webhook_token`, NULL, NULL, `created_at`, `memory`, `queue_seq`, `claim_holder`, `claim_until`, `stop_requested` FROM `agents`;
--> statement-breakpoint
DROP TABLE `agents`;
--> statement-breakpoint
CREATE INDEX `conversations_owner_agent` ON `conversations` (`owner`,`agent`);
--> statement-breakpoint
CREATE INDEX `conversations_parent` ON `conversations` (`parent_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `conversations_webhook_token` ON `conversations` (`webhook_token`);
--> statement-breakpoint
-- A conversation without agent is listed in its person's index stream, as a `conversation:` entry.
-- Each one is a change at the end of its person's stream, numbered after the stream's head, which
-- moves last.
INSERT OR IGNORE INTO `sync_streams` (`stream`, `head`, `floor`)
SELECT DISTINCT 'index:' || `owner`, 0, 0 FROM `conversations` WHERE `agent` IS NULL;
--> statement-breakpoint
INSERT INTO `sync_changes` (`stream`, `position`, `key`, `value`)
WITH `listed` AS (
	SELECT 'index:' || `owner` AS `stream`, 'conversation:' || `id` AS `key`,
		ROW_NUMBER() OVER (PARTITION BY `owner` ORDER BY `created_at`, `id`) AS `n`,
		json_object('id', `id`, 'organizationId', `organization_id`, 'model', `model`,
			'stopped', json(CASE WHEN `stopped` THEN 'true' ELSE 'false' END),
			'createdAt', strftime('%Y-%m-%dT%H:%M:%fZ', `created_at` / 1000.0, 'unixepoch'),
			'title', `title`, 'branchedFrom', json('null')) AS `value`
	FROM `conversations` WHERE `agent` IS NULL
)
SELECT `l`.`stream`, `s`.`head` + `l`.`n`, `l`.`key`, `l`.`value`
FROM `listed` `l` JOIN `sync_streams` `s` ON `s`.`stream` = `l`.`stream`;
--> statement-breakpoint
INSERT INTO `sync_entries` (`stream`, `key`, `position`, `value`)
WITH `listed` AS (
	SELECT 'index:' || `owner` AS `stream`, 'conversation:' || `id` AS `key`,
		ROW_NUMBER() OVER (PARTITION BY `owner` ORDER BY `created_at`, `id`) AS `n`,
		json_object('id', `id`, 'organizationId', `organization_id`, 'model', `model`,
			'stopped', json(CASE WHEN `stopped` THEN 'true' ELSE 'false' END),
			'createdAt', strftime('%Y-%m-%dT%H:%M:%fZ', `created_at` / 1000.0, 'unixepoch'),
			'title', `title`, 'branchedFrom', json('null')) AS `value`
	FROM `conversations` WHERE `agent` IS NULL
)
SELECT `l`.`stream`, `l`.`key`, `s`.`head` + `l`.`n`, `l`.`value`
FROM `listed` `l` JOIN `sync_streams` `s` ON `s`.`stream` = `l`.`stream`;
--> statement-breakpoint
UPDATE `sync_streams` SET `head` = `head` + (
	SELECT COUNT(*) FROM `conversations` WHERE `agent` IS NULL AND 'index:' || `owner` = `sync_streams`.`stream`
)
WHERE `stream` IN (SELECT 'index:' || `owner` FROM `conversations` WHERE `agent` IS NULL);
--> statement-breakpoint
-- The actions on conversations took the place of those on agents and loose threads (ADR 0020), in
-- the rights credentials hold. A right to manage an agent also manages its conversation.
UPDATE `api_keys` SET `rights` = trim(replace(replace(replace(replace(replace(replace(replace(' ' || `rights` || ' ', ' agent.see ', ' conversation.see '), ' agent.talk ', ' conversation.talk '), ' agent.manage ', ' agent.manage conversation.manage '), ' thread.start ', ' conversation.start '), ' thread.see ', ' conversation.see '), ' thread.talk ', ' conversation.talk '), ' thread.promote ', ' conversation.manage '));
--> statement-breakpoint
UPDATE `oauth_authorizations` SET `rights` = trim(replace(replace(replace(replace(replace(replace(replace(' ' || `rights` || ' ', ' agent.see ', ' conversation.see '), ' agent.talk ', ' conversation.talk '), ' agent.manage ', ' agent.manage conversation.manage '), ' thread.start ', ' conversation.start '), ' thread.see ', ' conversation.see '), ' thread.talk ', ' conversation.talk '), ' thread.promote ', ' conversation.manage '));
--> statement-breakpoint
UPDATE `oauth_tokens` SET `rights` = trim(replace(replace(replace(replace(replace(replace(replace(' ' || `rights` || ' ', ' agent.see ', ' conversation.see '), ' agent.talk ', ' conversation.talk '), ' agent.manage ', ' agent.manage conversation.manage '), ' thread.start ', ' conversation.start '), ' thread.see ', ' conversation.see '), ' thread.talk ', ' conversation.talk '), ' thread.promote ', ' conversation.manage '));
