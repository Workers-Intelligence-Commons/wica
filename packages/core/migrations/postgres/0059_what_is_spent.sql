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
CREATE TABLE "room_payers" (
	"room_id" text PRIMARY KEY NOT NULL,
	"bank_id" text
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
	"state" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_access" ADD COLUMN "by_bank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_access" ADD COLUMN "bank_id" text;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "by_bank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "bank_id" text;--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "by_bank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "links" ADD COLUMN "bank_id" text;--> statement-breakpoint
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
ALTER TABLE "room_payers" ADD CONSTRAINT "room_payers_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_payers" ADD CONSTRAINT "room_payers_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_prices" ADD CONSTRAINT "model_prices_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_prices" ADD CONSTRAINT "model_prices_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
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
CREATE INDEX "room_payers_bank" ON "room_payers" USING btree ("bank_id");--> statement-breakpoint
CREATE UNIQUE INDEX "model_prices_one" ON "model_prices" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),"model");--> statement-breakpoint
CREATE INDEX "spendings_payer_person" ON "spendings" USING btree ("payer_person_id","at");--> statement-breakpoint
CREATE INDEX "spendings_payer_organization" ON "spendings" USING btree ("payer_organization_id","at");--> statement-breakpoint
CREATE INDEX "spendings_at" ON "spendings" USING btree ("at");--> statement-breakpoint
CREATE INDEX "spendings_person" ON "spendings" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "spendings_asked_by" ON "spendings" USING btree ("asked_by");--> statement-breakpoint
CREATE INDEX "spendings_room" ON "spendings" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "spendings_budget" ON "spendings" USING btree ("budget_id");--> statement-breakpoint
CREATE INDEX "spendings_bank" ON "spendings" USING btree ("bank_id","person_id");--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "links" ADD CONSTRAINT "links_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD COLUMN "by_bank" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD COLUMN "bank_id" text;--> statement-breakpoint
ALTER TABLE "contact_request_shares" ADD CONSTRAINT "contact_request_shares_bank_id_banks_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."banks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- A model set before this without its prices was given a dollar for each of them (ADR 0088).
UPDATE "settings" SET "value" = ("value"::jsonb - 'prices')::text WHERE "name" = 'model' AND "value"::jsonb -> 'prices' @> '{"input":1,"output":1,"cacheRead":1,"cacheWrite":1}'::jsonb;
