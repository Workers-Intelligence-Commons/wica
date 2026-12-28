CREATE TABLE "channel_members" (
	"channel_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"position" integer NOT NULL,
	"host" boolean NOT NULL,
	CONSTRAINT "channel_members_channel_id_agent_id_pk" PRIMARY KEY("channel_id","agent_id")
);
--> statement-breakpoint
ALTER TABLE "channel_members" ADD CONSTRAINT "channel_members_channel_id_conversations_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_members" ADD CONSTRAINT "channel_members_agent_id_conversations_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "channel_members_agent" ON "channel_members" USING btree ("agent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "channel_members_host" ON "channel_members" USING btree ("channel_id") WHERE "host";--> statement-breakpoint
INSERT INTO "channel_members" ("channel_id", "agent_id", "position", "host")
SELECT c.id, m.value, m.place - 1, m.value IS NOT DISTINCT FROM c.place::jsonb ->> 'host'
FROM conversations c, jsonb_array_elements_text(c.place::jsonb -> 'members') WITH ORDINALITY AS m(value, place)
WHERE c.agent = 'channel' AND EXISTS (SELECT 1 FROM conversations a WHERE a.id = m.value)
ORDER BY c.id, m.place
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE conversations SET place = ((place::jsonb - 'members') - 'host')::text WHERE agent = 'channel' AND place IS NOT NULL;
