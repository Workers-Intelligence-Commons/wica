-- ADR 0023: the conversation is the stored unit, with an agent or none. The agents table becomes
-- the conversations table: a loose thread becomes a conversation without agent, the name becomes
-- the title, a branch names where it comes from, and the promotion of a thread is gone.
ALTER TABLE "agents" RENAME TO "conversations";--> statement-breakpoint
ALTER TABLE "conversations" RENAME COLUMN "name" TO "title";--> statement-breakpoint
ALTER TABLE "conversations" RENAME COLUMN "kind" TO "agent";--> statement-breakpoint
ALTER TABLE "conversations" ALTER COLUMN "agent" DROP NOT NULL;--> statement-breakpoint
UPDATE "conversations" SET "agent" = NULL WHERE "agent" = 'thread';--> statement-breakpoint
ALTER TABLE "conversations" DROP COLUMN "promoted_to";--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "branched_from" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "branched_at" text;--> statement-breakpoint
ALTER INDEX "agents_owner_kind" RENAME TO "conversations_owner_agent";--> statement-breakpoint
ALTER INDEX "agents_parent" RENAME TO "conversations_parent";--> statement-breakpoint
ALTER INDEX "agents_webhook_token" RENAME TO "conversations_webhook_token";--> statement-breakpoint
-- A conversation without agent is listed in its person's index stream, as a `conversation:` entry.
-- Each one is a change at the end of its person's stream, numbered after the stream's head, which
-- moves last.
INSERT INTO "sync_streams" ("stream", "head", "floor")
SELECT DISTINCT 'index:' || "owner", 0, 0 FROM "conversations" WHERE "agent" IS NULL
ON CONFLICT ("stream") DO NOTHING;--> statement-breakpoint
WITH "listed" AS (
	SELECT 'index:' || "owner" AS "stream", 'conversation:' || "id" AS "key",
		ROW_NUMBER() OVER (PARTITION BY "owner" ORDER BY "created_at", "id") AS "n",
		json_build_object('id', "id", 'organizationId', "organization_id", 'model', "model",
			'stopped', "stopped",
			'createdAt', to_char("created_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
			'title', "title", 'branchedFrom', NULL)::text AS "value"
	FROM "conversations" WHERE "agent" IS NULL
)
INSERT INTO "sync_changes" ("stream", "position", "key", "value")
SELECT "l"."stream", "s"."head" + "l"."n", "l"."key", "l"."value"
FROM "listed" "l" JOIN "sync_streams" "s" ON "s"."stream" = "l"."stream";--> statement-breakpoint
WITH "listed" AS (
	SELECT 'index:' || "owner" AS "stream", 'conversation:' || "id" AS "key",
		ROW_NUMBER() OVER (PARTITION BY "owner" ORDER BY "created_at", "id") AS "n",
		json_build_object('id', "id", 'organizationId', "organization_id", 'model', "model",
			'stopped', "stopped",
			'createdAt', to_char("created_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
			'title', "title", 'branchedFrom', NULL)::text AS "value"
	FROM "conversations" WHERE "agent" IS NULL
)
INSERT INTO "sync_entries" ("stream", "key", "position", "value")
SELECT "l"."stream", "l"."key", "s"."head" + "l"."n", "l"."value"
FROM "listed" "l" JOIN "sync_streams" "s" ON "s"."stream" = "l"."stream";--> statement-breakpoint
UPDATE "sync_streams" SET "head" = "head" + "c"."count"
FROM (
	SELECT 'index:' || "owner" AS "stream", COUNT(*) AS "count"
	FROM "conversations" WHERE "agent" IS NULL GROUP BY "owner"
) "c"
WHERE "sync_streams"."stream" = "c"."stream";--> statement-breakpoint
-- The actions on conversations took the place of those on agents and loose threads (ADR 0020), in
-- the rights credentials hold. A right to manage an agent also manages its conversation.
UPDATE "api_keys" SET "rights" = trim(replace(replace(replace(replace(replace(replace(replace(' ' || "rights" || ' ', ' agent.see ', ' conversation.see '), ' agent.talk ', ' conversation.talk '), ' agent.manage ', ' agent.manage conversation.manage '), ' thread.start ', ' conversation.start '), ' thread.see ', ' conversation.see '), ' thread.talk ', ' conversation.talk '), ' thread.promote ', ' conversation.manage '));--> statement-breakpoint
UPDATE "oauth_authorizations" SET "rights" = trim(replace(replace(replace(replace(replace(replace(replace(' ' || "rights" || ' ', ' agent.see ', ' conversation.see '), ' agent.talk ', ' conversation.talk '), ' agent.manage ', ' agent.manage conversation.manage '), ' thread.start ', ' conversation.start '), ' thread.see ', ' conversation.see '), ' thread.talk ', ' conversation.talk '), ' thread.promote ', ' conversation.manage '));--> statement-breakpoint
UPDATE "oauth_tokens" SET "rights" = trim(replace(replace(replace(replace(replace(replace(replace(' ' || "rights" || ' ', ' agent.see ', ' conversation.see '), ' agent.talk ', ' conversation.talk '), ' agent.manage ', ' agent.manage conversation.manage '), ' thread.start ', ' conversation.start '), ' thread.see ', ' conversation.see '), ' thread.talk ', ' conversation.talk '), ' thread.promote ', ' conversation.manage '));
