-- Who each thing is shared with, in a table for each kind of thing (ADR 0082).
CREATE TABLE "agent_access" (
	"agent_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "agent_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "channel_access" (
	"channel_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "channel_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "channel_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "connector_access" (
	"connector_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "connector_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "connector_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "machine_access" (
	"machine_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "machine_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "machine_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "model_access" (
	"connection_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "model_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "model_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "model_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_person_id" text,
	"owner_organization_id" text,
	"provider" text NOT NULL,
	"server_id" text,
	CONSTRAINT "model_connections_one_owner" CHECK ("owner_person_id" is null or "owner_organization_id" is null)
);
--> statement-breakpoint
CREATE TABLE "shelf_folder_access" (
	"folder_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "shelf_folder_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "shelf_folder_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
CREATE TABLE "shelf_folders" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill_access" (
	"skill_id" text NOT NULL,
	"person_id" text,
	"organization_id" text,
	"level" text NOT NULL,
	"given_by" text,
	"given_at" timestamp with time zone NOT NULL,
	CONSTRAINT "skill_access_to" CHECK ("person_id" is null or "organization_id" is null),
	CONSTRAINT "skill_access_level" CHECK ("level" in ('see', 'use', 'manage'))
);
--> statement-breakpoint
DROP INDEX "connectors_visibility";
--> statement-breakpoint
DROP INDEX "machines_visibility";
--> statement-breakpoint
DROP INDEX "skills_visibility";
--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_access" ADD CONSTRAINT "agent_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_channel_id_rooms_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "channel_access" ADD CONSTRAINT "channel_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_access" ADD CONSTRAINT "connector_access_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_access" ADD CONSTRAINT "connector_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_access" ADD CONSTRAINT "connector_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_access" ADD CONSTRAINT "connector_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_access" ADD CONSTRAINT "machine_access_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_access" ADD CONSTRAINT "machine_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_access" ADD CONSTRAINT "machine_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_access" ADD CONSTRAINT "machine_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_access" ADD CONSTRAINT "model_access_connection_id_model_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."model_connections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_access" ADD CONSTRAINT "model_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_access" ADD CONSTRAINT "model_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_access" ADD CONSTRAINT "model_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_connections" ADD CONSTRAINT "model_connections_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_connections" ADD CONSTRAINT "model_connections_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_connections" ADD CONSTRAINT "model_connections_server_id_model_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."model_servers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_folder_access" ADD CONSTRAINT "shelf_folder_access_folder_id_shelf_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."shelf_folders"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_folder_access" ADD CONSTRAINT "shelf_folder_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_folder_access" ADD CONSTRAINT "shelf_folder_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_folder_access" ADD CONSTRAINT "shelf_folder_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_folders" ADD CONSTRAINT "shelf_folders_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skill_access" ADD CONSTRAINT "skill_access_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skill_access" ADD CONSTRAINT "skill_access_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skill_access" ADD CONSTRAINT "skill_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skill_access" ADD CONSTRAINT "skill_access_given_by_people_id_fk" FOREIGN KEY ("given_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_access_one" ON "agent_access" USING btree ("agent_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "agent_access_person" ON "agent_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "agent_access_organization" ON "agent_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "channel_access_one" ON "channel_access" USING btree ("channel_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "channel_access_person" ON "channel_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "channel_access_organization" ON "channel_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "connector_access_one" ON "connector_access" USING btree ("connector_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "connector_access_person" ON "connector_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "connector_access_organization" ON "connector_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "machine_access_one" ON "machine_access" USING btree ("machine_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "machine_access_person" ON "machine_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "machine_access_organization" ON "machine_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "model_access_one" ON "model_access" USING btree ("connection_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "model_access_person" ON "model_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "model_access_organization" ON "model_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "model_connections_one" ON "model_connections" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),"provider");
--> statement-breakpoint
CREATE UNIQUE INDEX "shelf_folder_access_one" ON "shelf_folder_access" USING btree ("folder_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "shelf_folder_access_person" ON "shelf_folder_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "shelf_folder_access_organization" ON "shelf_folder_access" USING btree ("organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "skill_access_one" ON "skill_access" USING btree ("skill_id",coalesce("person_id", ''),coalesce("organization_id", ''));
--> statement-breakpoint
CREATE INDEX "skill_access_person" ON "skill_access" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "skill_access_organization" ON "skill_access" USING btree ("organization_id");
--> statement-breakpoint
-- What each Connector, skill and machine was shown to becomes who may use it. One shown to an
-- organization that is gone was shown to nobody, and stays so.
INSERT INTO connector_access (connector_id, person_id, organization_id, level, given_by, given_at)
SELECT id, NULL, NULL, 'use', created_by, created_at FROM connectors WHERE visibility_key = 'instance';
--> statement-breakpoint
INSERT INTO connector_access (connector_id, person_id, organization_id, level, given_by, given_at)
SELECT t.id, NULL, o.id, 'use', t.created_by, t.created_at FROM connectors t JOIN organizations o ON t.visibility_key = 'organization:' || o.id;
--> statement-breakpoint
INSERT INTO skill_access (skill_id, person_id, organization_id, level, given_by, given_at)
SELECT id, NULL, NULL, 'use', created_by, created_at FROM skills WHERE visibility_key = 'instance';
--> statement-breakpoint
INSERT INTO skill_access (skill_id, person_id, organization_id, level, given_by, given_at)
SELECT t.id, NULL, o.id, 'use', t.created_by, t.created_at FROM skills t JOIN organizations o ON t.visibility_key = 'organization:' || o.id;
--> statement-breakpoint
INSERT INTO machine_access (machine_id, person_id, organization_id, level, given_by, given_at)
SELECT id, NULL, NULL, 'use', owner, created_at FROM machines WHERE visibility = 'instance';
--> statement-breakpoint
INSERT INTO machine_access (machine_id, person_id, organization_id, level, given_by, given_at)
SELECT t.id, NULL, o.id, 'use', t.owner, t.created_at FROM machines t JOIN organizations o ON t.visibility = 'organization:' || o.id;
--> statement-breakpoint
INSERT INTO model_connections (id, owner_person_id, owner_organization_id, provider, server_id)
SELECT CASE WHEN owner_person_id IS NOT NULL THEN 'person:' || owner_person_id WHEN owner_organization_id IS NOT NULL THEN 'organization:' || owner_organization_id ELSE 'instance' END || '/' || id, owner_person_id, owner_organization_id, id, id FROM model_servers;
--> statement-breakpoint
INSERT INTO model_connections (id, owner_person_id, owner_organization_id, provider, server_id)
SELECT CASE WHEN owner_person_id IS NOT NULL THEN 'person:' || owner_person_id WHEN owner_organization_id IS NOT NULL THEN 'organization:' || owner_organization_id ELSE 'instance' END || '/' || substr(name, 7), owner_person_id, owner_organization_id, substr(name, 7), NULL FROM secrets
WHERE name LIKE 'model:%' AND substr(name, 7) NOT LIKE 'server-%'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "connectors" DROP COLUMN "visibility_key";
--> statement-breakpoint
ALTER TABLE "machines" DROP COLUMN "visibility";
--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "visibility_key";
