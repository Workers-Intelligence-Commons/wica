ALTER TABLE `agent_timers` ADD `cancelled_at` integer;
--> statement-breakpoint
-- A timer that waits is in its person's index stream (ADR 0011), as a `timer:` entry, so those set
-- before get theirs. Each one is a change at the end of its person's stream, numbered after the
-- stream's head, which moves last. The deadline of a call is no timer of the agent.
INSERT OR IGNORE INTO `sync_streams` (`stream`, `head`, `floor`)
SELECT DISTINCT `stream`, 0, 0 FROM (
	SELECT 'index:' || `c`.`owner` AS `stream` FROM `agent_timers` `t` JOIN `conversations` `c` ON `c`.`id` = `t`.`agent_id` WHERE `t`.`id` <> 'deadline'
);
--> statement-breakpoint
INSERT INTO `sync_changes` (`stream`, `position`, `key`, `value`)
WITH `planned` AS (
	SELECT 'index:' || `c`.`owner` AS `stream`, 'timer:' || `t`.`agent_id` || '/' || `t`.`id` AS `key`,
		ROW_NUMBER() OVER (PARTITION BY `c`.`owner` ORDER BY `t`.`next_at`, `t`.`agent_id`, `t`.`id`) AS `n`,
		json_patch(
			json_object('id', `t`.`id`, 'conversationId', `t`.`agent_id`, 'note', `t`.`note`,
				'agentId', CASE WHEN `c`.`agent` = 'seat' THEN json_extract(`c`.`place`, '$.agent') ELSE `t`.`agent_id` END,
				'nextAt', strftime('%Y-%m-%dT%H:%M:%fZ', `t`.`next_at` / 1000.0, 'unixepoch')),
			CASE WHEN `c`.`agent` = 'seat' THEN json_object('channelId', json_extract(`c`.`place`, '$.channel')) ELSE '{}' END
		) AS `value`, `t`.`every_ms` AS `every`
	FROM `agent_timers` `t` JOIN `conversations` `c` ON `c`.`id` = `t`.`agent_id`
	WHERE `t`.`id` <> 'deadline'
)
SELECT `p`.`stream`, `s`.`head` + `p`.`n`, `p`.`key`, json_set(`p`.`value`, '$.everyMs', `p`.`every`)
FROM `planned` `p` JOIN `sync_streams` `s` ON `s`.`stream` = `p`.`stream`;
--> statement-breakpoint
INSERT INTO `sync_entries` (`stream`, `key`, `position`, `value`)
WITH `planned` AS (
	SELECT 'index:' || `c`.`owner` AS `stream`, 'timer:' || `t`.`agent_id` || '/' || `t`.`id` AS `key`,
		ROW_NUMBER() OVER (PARTITION BY `c`.`owner` ORDER BY `t`.`next_at`, `t`.`agent_id`, `t`.`id`) AS `n`,
		json_patch(
			json_object('id', `t`.`id`, 'conversationId', `t`.`agent_id`, 'note', `t`.`note`,
				'agentId', CASE WHEN `c`.`agent` = 'seat' THEN json_extract(`c`.`place`, '$.agent') ELSE `t`.`agent_id` END,
				'nextAt', strftime('%Y-%m-%dT%H:%M:%fZ', `t`.`next_at` / 1000.0, 'unixepoch')),
			CASE WHEN `c`.`agent` = 'seat' THEN json_object('channelId', json_extract(`c`.`place`, '$.channel')) ELSE '{}' END
		) AS `value`, `t`.`every_ms` AS `every`
	FROM `agent_timers` `t` JOIN `conversations` `c` ON `c`.`id` = `t`.`agent_id`
	WHERE `t`.`id` <> 'deadline'
)
SELECT `p`.`stream`, `p`.`key`, `s`.`head` + `p`.`n`, json_set(`p`.`value`, '$.everyMs', `p`.`every`)
FROM `planned` `p` JOIN `sync_streams` `s` ON `s`.`stream` = `p`.`stream`;
--> statement-breakpoint
UPDATE `sync_streams` SET `head` = (SELECT max(`position`) FROM `sync_changes` WHERE `stream` = `sync_streams`.`stream`)
WHERE `stream` IN (
	SELECT 'index:' || `c`.`owner` FROM `agent_timers` `t` JOIN `conversations` `c` ON `c`.`id` = `t`.`agent_id` WHERE `t`.`id` <> 'deadline'
);
