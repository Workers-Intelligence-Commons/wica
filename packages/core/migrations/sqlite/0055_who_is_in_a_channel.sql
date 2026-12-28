CREATE TABLE `channel_members` (
	`channel_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`position` integer NOT NULL,
	`host` integer NOT NULL,
	PRIMARY KEY(`channel_id`, `agent_id`),
	FOREIGN KEY (`channel_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `conversations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `channel_members_agent` ON `channel_members` (`agent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `channel_members_host` ON `channel_members` (`channel_id`) WHERE "host";--> statement-breakpoint
INSERT OR IGNORE INTO `channel_members` (`channel_id`, `agent_id`, `position`, `host`)
SELECT c.id, m.value, m.key, m.value IS json_extract(c.place, '$.host')
FROM conversations c, json_each(c.place, '$.members') m
WHERE c.agent = 'channel' AND EXISTS (SELECT 1 FROM conversations a WHERE a.id = m.value)
ORDER BY c.id, m.key;--> statement-breakpoint
UPDATE conversations SET place = json_remove(place, '$.members', '$.host') WHERE agent = 'channel' AND place IS NOT NULL;
