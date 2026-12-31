ALTER TABLE "agent_checks" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "agent_timers" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "agent_checks" ADD CONSTRAINT "agent_checks_asked_by_people_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_timers" ADD CONSTRAINT "agent_timers_asked_by_people_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_checks_asked" ON "agent_checks" USING btree ("asked_by");--> statement-breakpoint
CREATE INDEX "agent_timers_asked" ON "agent_timers" USING btree ("asked_by");