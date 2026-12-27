-- What waited for the end of quiet hours does not say what it is about: nothing could take it back.
DELETE FROM "agent_held_notifications";--> statement-breakpoint
ALTER TABLE "agent_held_notifications" ADD COLUMN "about" text NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_held_notifications" ADD COLUMN "who" text NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_held_notifications" ADD COLUMN "path" text NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_held_notifications" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "agent_held_notifications_person" ON "agent_held_notifications" USING btree ("person_id");