CREATE TABLE "bank_access" (
	"bank_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	"from_access" boolean DEFAULT false NOT NULL,
	"link_id" text,
	CONSTRAINT "bank_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "bank_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "bank_people" (
	"bank_id" text NOT NULL,
	"person_id" text NOT NULL,
	"extra" bigint DEFAULT 0 NOT NULL,
	"room_id" text,
	"asked_at" timestamp with time zone,
	CONSTRAINT "bank_people_bank_id_person_id_pk" PRIMARY KEY("bank_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "banks" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"name" text NOT NULL,
	"provider" text NOT NULL,
	"amount" bigint NOT NULL,
	"per_person" bigint,
	"step" bigint NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_removals" (
	"link_id" text NOT NULL,
	"person_id" text NOT NULL,
	CONSTRAINT "link_removals_link_id_person_id_pk" PRIMARY KEY("link_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "links" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"room_id" text NOT NULL,
	"kind" text NOT NULL,
	"level" text NOT NULL,
	"made_by" text NOT NULL,
	"from_access" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"by_bank" boolean DEFAULT false NOT NULL,
	"bank_id" text,
	CONSTRAINT "links_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "room_payers" (
	"room_id" text PRIMARY KEY NOT NULL,
	"bank_id" text
);
--> statement-breakpoint
CREATE TABLE "account_requests" (
	"person_id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "own_buttons" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"room" text NOT NULL,
	"name" text NOT NULL,
	"text" text NOT NULL,
	"made_at" timestamp with time zone NOT NULL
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
	"by_bank" boolean DEFAULT false NOT NULL,
	"bank_id" text,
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
CREATE TABLE "former_usernames" (
	"username" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL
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
CREATE TABLE "model_prices" (
	"owner_person_id" text,
	"owner_organization_id" text,
	"model" text NOT NULL,
	"input" double precision NOT NULL,
	"output" double precision NOT NULL,
	"cache_read" double precision NOT NULL,
	"cache_write" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "said_journals" (
	"journal" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"up_to" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "said_messages" (
	"journal" text NOT NULL,
	"item" text NOT NULL,
	"room_id" text NOT NULL,
	"at" text NOT NULL,
	"author" text NOT NULL,
	"sender" text,
	"words" text NOT NULL,
	"folded" text NOT NULL,
	CONSTRAINT "said_messages_journal_item_pk" PRIMARY KEY("journal","item")
);
--> statement-breakpoint
CREATE TABLE "spendings" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"payer_person_id" text,
	"payer_organization_id" text,
	"person_id" text,
	"asked_by" text,
	"room_id" text,
	"budget_id" text,
	"used_for" text NOT NULL,
	"bank_id" text,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"input" integer NOT NULL,
	"output" integer NOT NULL,
	"cache_read" integer NOT NULL,
	"cache_write" integer NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"characters" integer DEFAULT 0 NOT NULL,
	"state" text NOT NULL
);
--> statement-breakpoint
DROP INDEX "channel_members_host";--> statement-breakpoint
DROP INDEX "agent_access_one";--> statement-breakpoint
DROP INDEX "channel_access_one";--> statement-breakpoint
ALTER TABLE "seen_marks" ALTER COLUMN "room_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_access" ADD COLUMN "link_id" text;--> statement-breakpoint
ALTER TABLE "agent_access" ADD COLUMN "by_bank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_access" ADD COLUMN "bank_id" text;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "link_id" text;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "by_bank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "bank_id" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "sheet" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "system_language" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "text_size" text;--> statement-breakpoint
ALTER TABLE "machine_background_calls" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "machine_tasks" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "shelf_things" ADD COLUMN "asked_by" jsonb;--> statement-breakpoint
ALTER TABLE "bank_access" ADD CONSTRAINT "bank_access_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_access" ADD CONSTRAINT "bank_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_access" ADD CONSTRAINT "bank_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_access" ADD CONSTRAINT "bank_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_access" ADD CONSTRAINT "bank_access_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_people" ADD CONSTRAINT "bank_people_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_people" ADD CONSTRAINT "bank_people_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_people" ADD CONSTRAINT "bank_people_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banks" ADD CONSTRAINT "banks_id_rooms_id_fk" FOREIGN KEY ("id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "banks" ADD CONSTRAINT "banks_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_removals" ADD CONSTRAINT "link_removals_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_removals" ADD CONSTRAINT "link_removals_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_made_by_people_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_payers" ADD CONSTRAINT "room_payers_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_payers" ADD CONSTRAINT "room_payers_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_requests" ADD CONSTRAINT "account_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_buttons" ADD CONSTRAINT "own_buttons_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_id_people_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD CONSTRAINT "contact_request_shares_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD CONSTRAINT "contact_request_shares_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD CONSTRAINT "contact_request_shares_request" FOREIGN KEY ("from_id","to_id") REFERENCES "public"."contact_requests"("from_id","to_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_requests" ADD CONSTRAINT "contact_requests_from_id_people_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_requests" ADD CONSTRAINT "contact_requests_to_id_people_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_other_id_people_id_fk" FOREIGN KEY ("other_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "former_usernames" ADD CONSTRAINT "former_usernames_key_usernames_key_fk" FOREIGN KEY ("key") REFERENCES "public"."usernames"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people_here" ADD CONSTRAINT "people_here_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usernames" ADD CONSTRAINT "usernames_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_prices" ADD CONSTRAINT "model_prices_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_prices" ADD CONSTRAINT "model_prices_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "said_journals" ADD CONSTRAINT "said_journals_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "said_messages" ADD CONSTRAINT "said_messages_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_payer_person_id_people_id_fk" FOREIGN KEY ("payer_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_payer_organization_id_organizations_id_fk" FOREIGN KEY ("payer_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_asked_by_people_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_budget_id_rooms_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spendings" ADD CONSTRAINT "spendings_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bank_access_one" ON "bank_access" USING btree ("bank_id",coalesce("person_id", ''),coalesce("organization_id", ''),"given_by",coalesce("link_id", ''));--> statement-breakpoint
CREATE INDEX "bank_access_person" ON "bank_access" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "bank_access_organization" ON "bank_access" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "bank_people_person" ON "bank_people" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "bank_people_room" ON "bank_people" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "banks_person" ON "banks" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "link_removals_person" ON "link_removals" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "links_room" ON "links" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "links_made_by" ON "links" USING btree ("made_by");--> statement-breakpoint
CREATE INDEX "room_payers_bank" ON "room_payers" USING btree ("bank_id");--> statement-breakpoint
CREATE INDEX "account_requests_email" ON "account_requests" USING btree ("email");--> statement-breakpoint
CREATE INDEX "own_buttons_person" ON "own_buttons" USING btree ("person_id","made_at");--> statement-breakpoint
CREATE INDEX "own_buttons_room" ON "own_buttons" USING btree ("room");--> statement-breakpoint
CREATE INDEX "blocks_blocked" ON "blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE INDEX "contact_request_shares_room" ON "contact_request_shares" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "contact_requests_to" ON "contact_requests" USING btree ("to_id");--> statement-breakpoint
CREATE INDEX "contacts_other" ON "contacts" USING btree ("other_id");--> statement-breakpoint
CREATE INDEX "usernames_person" ON "usernames" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "model_prices_one" ON "model_prices" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),"model");--> statement-breakpoint
CREATE INDEX "said_journals_room" ON "said_journals" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "said_messages_room" ON "said_messages" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "spendings_payer_person" ON "spendings" USING btree ("payer_person_id","at");--> statement-breakpoint
CREATE INDEX "spendings_payer_organization" ON "spendings" USING btree ("payer_organization_id","at");--> statement-breakpoint
CREATE INDEX "spendings_at" ON "spendings" USING btree ("at");--> statement-breakpoint
CREATE INDEX "spendings_person" ON "spendings" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "spendings_asked_by" ON "spendings" USING btree ("asked_by");--> statement-breakpoint
CREATE INDEX "spendings_room" ON "spendings" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "spendings_budget" ON "spendings" USING btree ("budget_id");--> statement-breakpoint
CREATE INDEX "spendings_bank" ON "spendings" USING btree ("bank_id","person_id");--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_access_one" ON "agent_access" USING btree ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''),"given_by",coalesce("link_id", ''));--> statement-breakpoint
CREATE UNIQUE INDEX "channel_access_one" ON "channel_access" USING btree ("channel_id",coalesce("person_id", ''),coalesce("organization_id", ''),"given_by",coalesce("link_id", ''));--> statement-breakpoint
ALTER TABLE "channel_members" DROP COLUMN "host";