-- ADR 0027 and 0029: a conversation in the trash names when it went in, and a guest when it last
-- wrote, so that Wica erases each one after 30 days.
ALTER TABLE "conversations" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN "active_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "conversations_deleted" ON "conversations" USING btree ("deleted_at");