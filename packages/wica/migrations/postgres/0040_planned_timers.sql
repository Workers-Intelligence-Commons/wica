ALTER TABLE "agent_timers" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
-- A timer that waits is in its person's index stream (ADR 0011), as a `timer:` entry, so those set
-- before get theirs. Each one is a change at the end of its person's stream, numbered after the
-- stream's head, which moves last. The deadline of a call is no timer of the agent.
INSERT INTO "sync_streams" ("stream", "head", "floor")
SELECT DISTINCT "stream", 0, 0 FROM (
	SELECT 'index:' || "c"."owner" AS "stream" FROM "agent_timers" "t" JOIN "conversations" "c" ON "c"."id" = "t"."agent_id" WHERE "t"."id" <> 'deadline'
) AS "planned"
ON CONFLICT ("stream") DO NOTHING;--> statement-breakpoint
WITH "planned" AS (
	SELECT 'index:' || "c"."owner" AS "stream", 'timer:' || "t"."agent_id" || '/' || "t"."id" AS "key",
		ROW_NUMBER() OVER (PARTITION BY "c"."owner" ORDER BY "t"."next_at", "t"."agent_id", "t"."id") AS "n",
		(jsonb_build_object('id', "t"."id", 'conversationId', "t"."agent_id", 'note', "t"."note",
			'agentId', CASE WHEN "c"."agent" = 'seat' THEN "c"."place"::jsonb ->> 'agent' ELSE "t"."agent_id" END,
			'nextAt', to_char("t"."next_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
			'everyMs', "t"."every_ms")
			|| CASE WHEN "c"."agent" = 'seat' THEN jsonb_build_object('channelId', "c"."place"::jsonb ->> 'channel') ELSE '{}'::jsonb END
		)::text AS "value"
	FROM "agent_timers" "t" JOIN "conversations" "c" ON "c"."id" = "t"."agent_id"
	WHERE "t"."id" <> 'deadline'
)
INSERT INTO "sync_changes" ("stream", "position", "key", "value")
SELECT "p"."stream", "s"."head" + "p"."n", "p"."key", "p"."value"
FROM "planned" "p" JOIN "sync_streams" "s" ON "s"."stream" = "p"."stream";--> statement-breakpoint
WITH "planned" AS (
	SELECT 'index:' || "c"."owner" AS "stream", 'timer:' || "t"."agent_id" || '/' || "t"."id" AS "key",
		ROW_NUMBER() OVER (PARTITION BY "c"."owner" ORDER BY "t"."next_at", "t"."agent_id", "t"."id") AS "n",
		(jsonb_build_object('id', "t"."id", 'conversationId', "t"."agent_id", 'note', "t"."note",
			'agentId', CASE WHEN "c"."agent" = 'seat' THEN "c"."place"::jsonb ->> 'agent' ELSE "t"."agent_id" END,
			'nextAt', to_char("t"."next_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
			'everyMs', "t"."every_ms")
			|| CASE WHEN "c"."agent" = 'seat' THEN jsonb_build_object('channelId', "c"."place"::jsonb ->> 'channel') ELSE '{}'::jsonb END
		)::text AS "value"
	FROM "agent_timers" "t" JOIN "conversations" "c" ON "c"."id" = "t"."agent_id"
	WHERE "t"."id" <> 'deadline'
)
INSERT INTO "sync_entries" ("stream", "key", "position", "value")
SELECT "p"."stream", "p"."key", "s"."head" + "p"."n", "p"."value"
FROM "planned" "p" JOIN "sync_streams" "s" ON "s"."stream" = "p"."stream";--> statement-breakpoint
UPDATE "sync_streams" SET "head" = (SELECT max("position") FROM "sync_changes" WHERE "stream" = "sync_streams"."stream")
WHERE "stream" IN (
	SELECT 'index:' || "c"."owner" FROM "agent_timers" "t" JOIN "conversations" "c" ON "c"."id" = "t"."agent_id" WHERE "t"."id" <> 'deadline'
);
