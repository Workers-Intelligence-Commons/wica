CREATE TABLE "links" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"room_id" text NOT NULL,
	"kind" text NOT NULL,
	"level" text NOT NULL,
	"made_by" text NOT NULL,
	"from_access" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "links_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "blocks" (
	"person_id" text NOT NULL,
	"blocked_id" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	CONSTRAINT "blocks_person_id_blocked_id_pk" PRIMARY KEY("person_id","blocked_id")
);
--> statement-breakpoint
CREATE TABLE "contact_request_shares" (
	"from_id" text NOT NULL,
	"to_id" text NOT NULL,
	"room_id" text NOT NULL,
	"level" text NOT NULL,
	CONSTRAINT "contact_request_shares_from_id_to_id_room_id_pk" PRIMARY KEY("from_id","to_id","room_id")
);
--> statement-breakpoint
CREATE TABLE "contact_requests" (
	"from_id" text NOT NULL,
	"to_id" text NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"refused_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "contact_requests_from_id_to_id_pk" PRIMARY KEY("from_id","to_id")
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"person_id" text NOT NULL,
	"other_id" text NOT NULL,
	"since" timestamp with time zone NOT NULL,
	CONSTRAINT "contacts_person_id_other_id_pk" PRIMARY KEY("person_id","other_id")
);
--> statement-breakpoint
CREATE TABLE "people_here" (
	"person_id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "usernames" (
	"key" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"person_id" text NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usernames_username_unique" UNIQUE("username")
);
--> statement-breakpoint
DROP INDEX "channel_members_host";--> statement-breakpoint
DROP INDEX "agent_access_one";--> statement-breakpoint
DROP INDEX "channel_access_one";--> statement-breakpoint
ALTER TABLE "seen_marks" ALTER COLUMN "room_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_access" ADD COLUMN "link_id" text;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "link_id" text;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_made_by_people_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_id_people_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD CONSTRAINT "contact_request_shares_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD CONSTRAINT "contact_request_shares_request" FOREIGN KEY ("from_id","to_id") REFERENCES "public"."contact_requests"("from_id","to_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_requests" ADD CONSTRAINT "contact_requests_from_id_people_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_requests" ADD CONSTRAINT "contact_requests_to_id_people_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_other_id_people_id_fk" FOREIGN KEY ("other_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people_here" ADD CONSTRAINT "people_here_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usernames" ADD CONSTRAINT "usernames_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "links_room" ON "links" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "links_made_by" ON "links" USING btree ("made_by");--> statement-breakpoint
CREATE INDEX "blocks_blocked" ON "blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE INDEX "contact_request_shares_room" ON "contact_request_shares" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "contact_requests_to" ON "contact_requests" USING btree ("to_id");--> statement-breakpoint
CREATE INDEX "contacts_other" ON "contacts" USING btree ("other_id");--> statement-breakpoint
CREATE INDEX "usernames_person" ON "usernames" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_access_one" ON "agent_access" USING btree ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''),"given_by",coalesce("link_id", ''));--> statement-breakpoint
CREATE UNIQUE INDEX "channel_access_one" ON "channel_access" USING btree ("channel_id",coalesce("person_id", ''),coalesce("organization_id", ''),"given_by",coalesce("link_id", ''));--> statement-breakpoint
ALTER TABLE "channel_members" DROP COLUMN "host";