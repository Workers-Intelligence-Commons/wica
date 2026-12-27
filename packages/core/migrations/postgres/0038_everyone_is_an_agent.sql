DROP TABLE "agent_lineage_budgets" CASCADE;--> statement-breakpoint
DROP TABLE "agent_lineage_charges" CASCADE;--> statement-breakpoint
DROP TABLE "agent_lineage_questions" CASCADE;--> statement-breakpoint
DROP TABLE "agent_lineage_results" CASCADE;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "place" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "folder" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "favorite" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Every agent is of the same kind (ADR 0057): a sub-agent becomes an agent like the others. One
-- that shares its name with another agent of the same person, case and spaces ignored, takes a
-- number, since two agents of one owner never share a name (ADR 0034).
UPDATE "conversations" SET "title" = "conversations"."title" || ' ' || "named"."n"
FROM (
	SELECT "id", ROW_NUMBER() OVER (
		PARTITION BY "owner", lower(trim("title"))
		ORDER BY CASE "agent" WHEN 'agent' THEN 0 ELSE 1 END, "created_at", "id"
	) AS "n"
	FROM "conversations" WHERE "agent" IN ('agent', 'sub-agent') AND "deleted_at" IS NULL
) AS "named"
WHERE "named"."id" = "conversations"."id" AND "conversations"."agent" = 'sub-agent' AND "named"."n" > 1;--> statement-breakpoint
-- One that ended its task, which stopped it, is put away: paused and hidden.
UPDATE "conversations" SET "hidden" = true WHERE "agent" = 'sub-agent' AND "stopped";--> statement-breakpoint
-- Its entry in its person's index changes with it: a change at the end of the person's stream,
-- numbered after the stream's head, which moves last.
INSERT INTO "sync_changes" ("stream", "position", "key", "value")
SELECT "e"."stream", "s"."head" + ROW_NUMBER() OVER (PARTITION BY "e"."stream" ORDER BY "e"."key"), "e"."key",
	(("e"."value"::jsonb - 'parentId')
		|| jsonb_build_object('kind', 'agent', 'name', "c"."title")
		|| CASE WHEN "c"."hidden" THEN jsonb_build_object('hidden', true) ELSE '{}'::jsonb END)::text
FROM "conversations" "c"
JOIN "sync_entries" "e" ON "e"."stream" = 'index:' || "c"."owner" AND "e"."key" = 'agent:' || "c"."id"
JOIN "sync_streams" "s" ON "s"."stream" = "e"."stream"
WHERE "c"."agent" = 'sub-agent';--> statement-breakpoint
UPDATE "sync_entries" SET "value" = "ch"."value", "position" = "ch"."position"
FROM "sync_changes" "ch", "conversations" "c", "sync_streams" "s"
WHERE "c"."agent" = 'sub-agent'
	AND "sync_entries"."stream" = 'index:' || "c"."owner" AND "sync_entries"."key" = 'agent:' || "c"."id"
	AND "ch"."stream" = "sync_entries"."stream" AND "ch"."key" = "sync_entries"."key"
	AND "s"."stream" = "ch"."stream" AND "ch"."position" > "s"."head";--> statement-breakpoint
UPDATE "sync_streams" SET "head" = (SELECT max("position") FROM "sync_changes" WHERE "stream" = "sync_streams"."stream")
WHERE "stream" IN (SELECT 'index:' || "owner" FROM "conversations" WHERE "agent" = 'sub-agent');--> statement-breakpoint
UPDATE "conversations" SET "agent" = 'agent' WHERE "agent" = 'sub-agent';
