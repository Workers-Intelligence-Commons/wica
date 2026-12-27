-- Only the text for contributing could be withdrawn: what a withdrawal ended goes with it, so that
-- it does not come back in force.
DELETE FROM "consent_events" WHERE EXISTS (
	SELECT 1 FROM "consent_events" AS "later"
	WHERE "later"."person_id" = "consent_events"."person_id"
		AND "later"."consent_id" = "consent_events"."consent_id"
		AND "later"."kind" = 'withdraw'
		AND "later"."id" >= "consent_events"."id"
);--> statement-breakpoint
ALTER TABLE "contributions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "contributions" CASCADE;--> statement-breakpoint
ALTER TABLE "consent_events" ALTER COLUMN "version" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "consent_events" DROP COLUMN "kind";