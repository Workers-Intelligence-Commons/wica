-- Every room, and foreign keys wherever a row names another (ADR 0082).
CREATE TABLE "rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text,
	CONSTRAINT "rooms_id_person" UNIQUE("id","person_id")
);
--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
DROP INDEX "connectors_owner_name";
--> statement-breakpoint
DROP INDEX "skills_owner_name";
--> statement-breakpoint
ALTER TABLE "earlier_programs" DROP CONSTRAINT "earlier_programs_person_id_program_pk";
--> statement-breakpoint
ALTER TABLE "model_warnings" DROP CONSTRAINT "model_warnings_owner_key_provider_pk";
--> statement-breakpoint
ALTER TABLE "note_reads" DROP CONSTRAINT "note_reads_reader_root_key_path_pk";
--> statement-breakpoint
ALTER TABLE "notes" DROP CONSTRAINT "notes_root_key_path_pk";
--> statement-breakpoint
ALTER TABLE "temporary_roles" DROP CONSTRAINT "temporary_roles_organization_id_person_id_until_pk";
--> statement-breakpoint
ALTER TABLE "quota_usage" DROP CONSTRAINT "quota_usage_node_period_start_pk";
--> statement-breakpoint
ALTER TABLE "quota_wakes" DROP CONSTRAINT "quota_wakes_node_day_pk";
--> statement-breakpoint
ALTER TABLE "service_calls" DROP CONSTRAINT "service_calls_caller_call_id_pk";
--> statement-breakpoint
ALTER TABLE "sign_up_invitations" ALTER COLUMN "invited_by" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "connector_accounts" ALTER COLUMN "created_by" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "connectors" ALTER COLUMN "created_by" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "files" ALTER COLUMN "person" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "files" ALTER COLUMN "conversation_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "temporary_roles" ALTER COLUMN "organization_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "skills" ALTER COLUMN "created_by" DROP NOT NULL;
--> statement-breakpoint
-- What an object of Cloudflare holds for a person names people and organizations whose rows are in the
-- common database alone: it gets rows of its own, as it does for those to come (ADR 0082).
INSERT INTO "organizations" (id, name, created_at)
SELECT DISTINCT organization_id, '', now() FROM "conversations"
WHERE organization_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "people")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "people" (id, name, created_at)
SELECT person, 'Someone', now() FROM (
	SELECT owner AS person FROM "conversations"
	UNION SELECT person_id FROM "agent_person_settings"
	UNION SELECT person_id FROM "seen_marks"
	UNION SELECT person_id FROM "agent_held_notifications"
) AS named WHERE NOT EXISTS (SELECT 1 FROM "people")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- A guest is a row of the people like anyone, with the identity of a guest (ADR 0083).
INSERT INTO "people" (id, name, created_at)
SELECT 'guest:' || id, 'Guest', created_at FROM "guests" WHERE true
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "identities" (provider, subject, person_id, linked_at)
SELECT 'guest', substr(id, 7), id, created_at FROM "people" WHERE id LIKE 'guest:%'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "guest_counts" SET "key" = 'person:' || "key" WHERE "key" LIKE 'guest:%';
--> statement-breakpoint
-- A conversation whose person is gone is nobody's, and nothing leads to it any more.
INSERT INTO "rooms" (id, person_id)
SELECT id, owner FROM "conversations" WHERE owner IN (SELECT id FROM "people")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- On Cloudflare the conversations are in each person's object, so the common database learns the rooms
-- from what names them, and whose each one is from that object where nothing here says it.
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT o."conversation_id", CASE WHEN o."person" IN (SELECT id FROM "people") THEN o."person" END FROM "files" o
WHERE true AND o."conversation_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT CASE WHEN o."caller" LIKE 'agent:%' THEN substr(o."caller", 7) WHEN o."caller" LIKE 'check:%' THEN regexp_replace(substr(o."caller", 7), ':[^:]*$', '') END, CASE WHEN o."person" IN (SELECT id FROM "people") THEN o."person" END FROM "service_calls" o
WHERE true AND CASE WHEN o."caller" LIKE 'agent:%' THEN substr(o."caller", 7) WHEN o."caller" LIKE 'check:%' THEN regexp_replace(substr(o."caller", 7), ':[^:]*$', '') END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT o."conversation_id", CASE WHEN o."owner" IN (SELECT id FROM "people") THEN o."owner" END FROM "machine_background_calls" o
WHERE true AND o."conversation_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT substring(o."node" from '/agent:([^/]+)'), CASE WHEN substring(o."node" from '/person:([^/]+)') IN (SELECT id FROM "people") THEN substring(o."node" from '/person:([^/]+)') END FROM "quota_usage" o
WHERE true AND substring(o."node" from '/agent:([^/]+)') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT substring(o."node" from '/agent:([^/]+)'), CASE WHEN substring(o."node" from '/person:([^/]+)') IN (SELECT id FROM "people") THEN substring(o."node" from '/person:([^/]+)') END FROM "quota_caps" o
WHERE true AND substring(o."node" from '/agent:([^/]+)') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT substring(o."node" from '/agent:([^/]+)'), CASE WHEN substring(o."node" from '/person:([^/]+)') IN (SELECT id FROM "people") THEN substring(o."node" from '/person:([^/]+)') END FROM "quota_wake_limits" o
WHERE true AND substring(o."node" from '/agent:([^/]+)') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT substring(o."node" from '/agent:([^/]+)'), CASE WHEN substring(o."node" from '/person:([^/]+)') IN (SELECT id FROM "people") THEN substring(o."node" from '/person:([^/]+)') END FROM "quota_wakes" o
WHERE true AND substring(o."node" from '/agent:([^/]+)') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT o."conversation_id", CAST(NULL AS text) FROM "machine_tasks" o
WHERE true AND o."conversation_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT CASE WHEN o."root_key" LIKE 'agent:%' THEN substr(o."root_key", 7) END, CAST(NULL AS text) FROM "notes" o
WHERE true AND CASE WHEN o."root_key" LIKE 'agent:%' THEN substr(o."root_key", 7) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT o."reader", CAST(NULL AS text) FROM "note_reads" o
WHERE true AND o."reader" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "rooms" (id, person_id)
SELECT DISTINCT CASE WHEN o."root_key" LIKE 'agent:%' THEN substr(o."root_key", 7) END, CAST(NULL AS text) FROM "note_reads" o
WHERE true AND CASE WHEN o."root_key" LIKE 'agent:%' THEN substr(o."root_key", 7) END IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "conversations")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "agent_embeddings" ADD COLUMN "room_id" text;
--> statement-breakpoint
ALTER TABLE "agent_journals" ADD COLUMN "room_id" text;
--> statement-breakpoint
ALTER TABLE "earlier_programs" ADD COLUMN "api_key_id" text;
--> statement-breakpoint
ALTER TABLE "earlier_programs" ADD COLUMN "oauth_client_id" text;
--> statement-breakpoint
ALTER TABLE "guests" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "connectors" ADD COLUMN "through_machine" boolean;
--> statement-breakpoint
ALTER TABLE "connectors" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "connectors" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
ALTER TABLE "model_defaults" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "model_defaults" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
ALTER TABLE "model_servers" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "model_servers" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
ALTER TABLE "model_servers" ADD COLUMN "through_machine" boolean;
--> statement-breakpoint
ALTER TABLE "model_sign_ins" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "model_sign_ins" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
ALTER TABLE "model_warnings" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "model_warnings" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD COLUMN "room_id" text;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "room_id" text;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "quota_caps" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "quota_caps" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "quota_caps" ADD COLUMN "agent_id" text;
--> statement-breakpoint
ALTER TABLE "quota_usage" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "quota_usage" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "quota_usage" ADD COLUMN "agent_id" text;
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" ADD COLUMN "agent_id" text;
--> statement-breakpoint
ALTER TABLE "quota_wakes" ADD COLUMN "organization_id" text;
--> statement-breakpoint
ALTER TABLE "quota_wakes" ADD COLUMN "person_id" text;
--> statement-breakpoint
ALTER TABLE "quota_wakes" ADD COLUMN "agent_id" text;
--> statement-breakpoint
ALTER TABLE "secrets" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "secrets" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
ALTER TABLE "seen_marks" ADD COLUMN "room_id" text;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "agent_id" text;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "check_id" text;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "api_key_id" text;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "oauth_client_id" text;
--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "owner_person_id" text;
--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "owner_organization_id" text;
--> statement-breakpoint
UPDATE "agent_embeddings" SET "room_id" = CASE WHEN "conversation_id" LIKE '%~%' AND regexp_replace("conversation_id", '^.*~', '') ~ '^[0-9]+$' THEN regexp_replace("conversation_id", '~[^~]*$', '') ELSE "conversation_id" END;
--> statement-breakpoint
UPDATE "agent_journals" SET "room_id" = CASE WHEN "conversation_id" LIKE '%~%' AND regexp_replace("conversation_id", '^.*~', '') ~ '^[0-9]+$' THEN regexp_replace("conversation_id", '~[^~]*$', '') ELSE "conversation_id" END;
--> statement-breakpoint
UPDATE "connectors" SET "owner_person_id" = CASE WHEN "owner_key" LIKE 'person:%' THEN substr("owner_key", 8) END,
	"owner_organization_id" = CASE WHEN "owner_key" LIKE 'organization:%' THEN substr("owner_key", 14) END,
	"through_machine" = CASE WHEN "machine_id" IS NULL THEN false ELSE true END;
--> statement-breakpoint
UPDATE "earlier_programs" SET "api_key_id" = CASE WHEN "program" LIKE 'key:%' THEN substr("program", 5) END,
	"oauth_client_id" = CASE WHEN "program" LIKE 'client:%' THEN substr("program", 8) END;
--> statement-breakpoint
UPDATE "guests" SET "person_id" = 'guest:' || "id";
--> statement-breakpoint
UPDATE "model_defaults" SET "owner_person_id" = CASE WHEN "owner_key" LIKE 'person:%' THEN substr("owner_key", 8) END,
	"owner_organization_id" = CASE WHEN "owner_key" LIKE 'organization:%' THEN substr("owner_key", 14) END;
--> statement-breakpoint
UPDATE "model_servers" SET "owner_person_id" = CASE WHEN "owner_key" LIKE 'person:%' THEN substr("owner_key", 8) END,
	"owner_organization_id" = CASE WHEN "owner_key" LIKE 'organization:%' THEN substr("owner_key", 14) END,
	"through_machine" = CASE WHEN "machine_id" IS NULL THEN false ELSE true END;
--> statement-breakpoint
UPDATE "model_sign_ins" SET "owner_person_id" = CASE WHEN "owner_key" LIKE 'person:%' THEN substr("owner_key", 8) END,
	"owner_organization_id" = CASE WHEN "owner_key" LIKE 'organization:%' THEN substr("owner_key", 14) END;
--> statement-breakpoint
UPDATE "model_warnings" SET "owner_person_id" = CASE WHEN "owner_key" LIKE 'person:%' THEN substr("owner_key", 8) END,
	"owner_organization_id" = CASE WHEN "owner_key" LIKE 'organization:%' THEN substr("owner_key", 14) END;
--> statement-breakpoint
UPDATE "note_reads" SET "room_id" = CASE WHEN "root_key" LIKE 'agent:%' THEN substr("root_key", 7) END,
	"person_id" = CASE WHEN "root_key" LIKE 'person:%' THEN substr("root_key", 8) END,
	"organization_id" = CASE WHEN "root_key" LIKE 'organization:%' THEN substr("root_key", 14) END;
--> statement-breakpoint
UPDATE "notes" SET "room_id" = CASE WHEN "root_key" LIKE 'agent:%' THEN substr("root_key", 7) END,
	"person_id" = CASE WHEN "root_key" LIKE 'person:%' THEN substr("root_key", 8) END,
	"organization_id" = CASE WHEN "root_key" LIKE 'organization:%' THEN substr("root_key", 14) END;
--> statement-breakpoint
UPDATE "quota_caps" SET "organization_id" = substring("node" from '/organization:([^/]+)'),
	"person_id" = substring("node" from '/person:([^/]+)'),
	"agent_id" = substring("node" from '/agent:([^/]+)');
--> statement-breakpoint
UPDATE "quota_usage" SET "organization_id" = substring("node" from '/organization:([^/]+)'),
	"person_id" = substring("node" from '/person:([^/]+)'),
	"agent_id" = substring("node" from '/agent:([^/]+)');
--> statement-breakpoint
UPDATE "quota_wake_limits" SET "organization_id" = substring("node" from '/organization:([^/]+)'),
	"person_id" = substring("node" from '/person:([^/]+)'),
	"agent_id" = substring("node" from '/agent:([^/]+)');
--> statement-breakpoint
UPDATE "quota_wakes" SET "organization_id" = substring("node" from '/organization:([^/]+)'),
	"person_id" = substring("node" from '/person:([^/]+)'),
	"agent_id" = substring("node" from '/agent:([^/]+)');
--> statement-breakpoint
UPDATE "secrets" SET "owner_person_id" = CASE WHEN "owner_kind" = 'person' THEN "owner_id" END,
	"owner_organization_id" = CASE WHEN "owner_kind" = 'organization' THEN "owner_id" END;
--> statement-breakpoint
UPDATE "seen_marks" SET "room_id" = CASE WHEN "journal" LIKE '%~%' AND regexp_replace("journal", '^.*~', '') ~ '^[0-9]+$' THEN regexp_replace("journal", '~[^~]*$', '') ELSE "journal" END;
--> statement-breakpoint
UPDATE "service_calls" SET "agent_id" = CASE WHEN "caller" LIKE 'agent:%' THEN substr("caller", 7) WHEN "caller" LIKE 'check:%' THEN regexp_replace(substr("caller", 7), ':[^:]*$', '') END,
	"check_id" = CASE WHEN "caller" LIKE 'check:%' THEN regexp_replace(substr("caller", 7), '^.*:', '') END,
	"api_key_id" = CASE WHEN "caller" LIKE 'program:%' AND substr("caller", length('program:' || "person" || ':') + 1) LIKE 'key:%' THEN substr(substr("caller", length('program:' || "person" || ':') + 1), 5) END,
	"oauth_client_id" = CASE WHEN "caller" LIKE 'program:%' AND substr("caller", length('program:' || "person" || ':') + 1) LIKE 'client:%' THEN substr(substr("caller", length('program:' || "person" || ':') + 1), 8) END;
--> statement-breakpoint
UPDATE "skills" SET "owner_person_id" = CASE WHEN "owner_key" LIKE 'person:%' THEN substr("owner_key", 8) END,
	"owner_organization_id" = CASE WHEN "owner_key" LIKE 'organization:%' THEN substr("owner_key", 14) END;
--> statement-breakpoint
UPDATE "temporary_roles" SET "organization_id" = nullif("organization_id", '');
--> statement-breakpoint
UPDATE "conversations" SET "organization_id" = NULL WHERE "organization_id" NOT IN (SELECT "id" FROM "organizations");
--> statement-breakpoint
UPDATE "conversations" SET "parent_id" = NULL WHERE "parent_id" NOT IN (SELECT "id" FROM "conversations");
--> statement-breakpoint
DELETE FROM "conversations" WHERE NOT EXISTS (SELECT 1 FROM "rooms" r WHERE r.id = "conversations".id AND r.person_id = "conversations".owner);
--> statement-breakpoint
DELETE FROM "agent_checks" WHERE ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "conversations"));
--> statement-breakpoint
DELETE FROM "agent_embeddings" WHERE ("room_id" IS NOT NULL AND "room_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "agent_held_notifications" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "conversations"));
--> statement-breakpoint
DELETE FROM "agent_journals" WHERE ("room_id" IS NOT NULL AND "room_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "agent_person_settings" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "agent_queue" WHERE ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "conversations"));
--> statement-breakpoint
DELETE FROM "agent_timers" WHERE ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "conversations"));
--> statement-breakpoint
DELETE FROM "machines" WHERE ("owner" IS NOT NULL AND "owner" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
UPDATE "connectors" SET "machine_id" = NULL WHERE "machine_id" NOT IN (SELECT "id" FROM "machines");
--> statement-breakpoint
UPDATE "connectors" SET "created_by" = NULL WHERE "created_by" NOT IN (SELECT "id" FROM "people");
--> statement-breakpoint
DELETE FROM "connectors" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
UPDATE "connector_accounts" SET "created_by" = NULL WHERE "created_by" NOT IN (SELECT "id" FROM "people");
--> statement-breakpoint
DELETE FROM "connector_accounts" WHERE ("connector_id" IS NOT NULL AND "connector_id" NOT IN (SELECT "id" FROM "connectors"));
--> statement-breakpoint
DELETE FROM "connector_sign_ins" WHERE ("connector_id" IS NOT NULL AND "connector_id" NOT IN (SELECT "id" FROM "connectors"))
	OR ("account_id" IS NOT NULL AND "account_id" NOT IN (SELECT "id" FROM "connector_accounts"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "consent_events" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "directory_group_members" WHERE ("group_id" IS NOT NULL AND "group_id" NOT IN (SELECT "id" FROM "directory_groups"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "earlier_programs" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("api_key_id" IS NOT NULL AND "api_key_id" NOT IN (SELECT "id" FROM "api_keys"))
	OR ("oauth_client_id" IS NOT NULL AND "oauth_client_id" NOT IN (SELECT "id" FROM "oauth_clients"));
--> statement-breakpoint
UPDATE "files" SET "person" = NULL WHERE "person" NOT IN (SELECT "id" FROM "people");
--> statement-breakpoint
UPDATE "files" SET "conversation_id" = NULL WHERE "conversation_id" NOT IN (SELECT "id" FROM "rooms");
--> statement-breakpoint
DELETE FROM "guests" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "instance_admins" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "machine_background_calls" WHERE ("conversation_id" IS NOT NULL AND "conversation_id" NOT IN (SELECT "id" FROM "rooms"))
	OR ("owner" IS NOT NULL AND "owner" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "machine_endpoints" WHERE ("owner" IS NOT NULL AND "owner" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "machine_local_servers" WHERE ("owner" IS NOT NULL AND "owner" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "machine_pairings" WHERE ("machine_id" IS NOT NULL AND "machine_id" NOT IN (SELECT "id" FROM "machines"));
--> statement-breakpoint
DELETE FROM "machine_tasks" WHERE ("machine_id" IS NOT NULL AND "machine_id" NOT IN (SELECT "id" FROM "machines"))
	OR ("conversation_id" IS NOT NULL AND "conversation_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "memberships" WHERE ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "model_defaults" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
UPDATE "model_servers" SET "machine_id" = NULL WHERE "machine_id" NOT IN (SELECT "id" FROM "machines");
--> statement-breakpoint
DELETE FROM "model_servers" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
DELETE FROM "model_sign_ins" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
DELETE FROM "model_warnings" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
DELETE FROM "note_reads" WHERE ("reader" IS NOT NULL AND "reader" NOT IN (SELECT "id" FROM "rooms"))
	OR ("room_id" IS NOT NULL AND "room_id" NOT IN (SELECT "id" FROM "rooms"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
DELETE FROM "notes" WHERE ("room_id" IS NOT NULL AND "room_id" NOT IN (SELECT "id" FROM "rooms"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
DELETE FROM "quota_caps" WHERE ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "quota_usage" WHERE ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "quota_wake_limits" WHERE ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "quota_wakes" WHERE ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "secrets" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
DELETE FROM "seen_marks" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("room_id" IS NOT NULL AND "room_id" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "service_calls" WHERE ("agent_id" IS NOT NULL AND "agent_id" NOT IN (SELECT "id" FROM "rooms"))
	OR ("api_key_id" IS NOT NULL AND "api_key_id" NOT IN (SELECT "id" FROM "api_keys"))
	OR ("oauth_client_id" IS NOT NULL AND "oauth_client_id" NOT IN (SELECT "id" FROM "oauth_clients"))
	OR ("person" IS NOT NULL AND "person" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
UPDATE "sessions" SET "passkey_id" = NULL WHERE "passkey_id" NOT IN (SELECT "id" FROM "passkeys");
--> statement-breakpoint
DELETE FROM "sessions" WHERE ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
UPDATE "setup_tokens" SET "used_by" = NULL WHERE "used_by" NOT IN (SELECT "id" FROM "people");
--> statement-breakpoint
UPDATE "shelf_things" SET "folder" = NULL WHERE "folder" NOT IN (SELECT "id" FROM "shelf_things");
--> statement-breakpoint
DELETE FROM "shelf_things" WHERE ("room" IS NOT NULL AND "room" NOT IN (SELECT "id" FROM "rooms"));
--> statement-breakpoint
DELETE FROM "shelf_saves" WHERE ("thing" IS NOT NULL AND "thing" NOT IN (SELECT "id" FROM "shelf_things"));
--> statement-breakpoint
DELETE FROM "shelf_versions" WHERE ("thing" IS NOT NULL AND "thing" NOT IN (SELECT "id" FROM "shelf_things"));
--> statement-breakpoint
UPDATE "sign_up_invitations" SET "invited_by" = NULL WHERE "invited_by" NOT IN (SELECT "id" FROM "people");
--> statement-breakpoint
UPDATE "skills" SET "created_by" = NULL WHERE "created_by" NOT IN (SELECT "id" FROM "people");
--> statement-breakpoint
DELETE FROM "skills" WHERE ("owner_person_id" IS NOT NULL AND "owner_person_id" NOT IN (SELECT "id" FROM "people"))
	OR ("owner_organization_id" IS NOT NULL AND "owner_organization_id" NOT IN (SELECT "id" FROM "organizations"));
--> statement-breakpoint
DELETE FROM "temporary_roles" WHERE ("organization_id" IS NOT NULL AND "organization_id" NOT IN (SELECT "id" FROM "organizations"))
	OR ("person_id" IS NOT NULL AND "person_id" NOT IN (SELECT "id" FROM "people"));
--> statement-breakpoint
ALTER TABLE "agent_embeddings" ALTER COLUMN "room_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "agent_journals" ALTER COLUMN "room_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "guests" ALTER COLUMN "person_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "connectors" ALTER COLUMN "through_machine" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "model_servers" ALTER COLUMN "through_machine" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "seen_marks" ALTER COLUMN "room_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "earlier_programs" DROP COLUMN "program";
--> statement-breakpoint
ALTER TABLE "connectors" DROP COLUMN "owner_key";
--> statement-breakpoint
ALTER TABLE "model_defaults" DROP COLUMN "owner_key";
--> statement-breakpoint
ALTER TABLE "model_servers" DROP COLUMN "owner_key";
--> statement-breakpoint
ALTER TABLE "model_sign_ins" DROP COLUMN "owner_key";
--> statement-breakpoint
ALTER TABLE "model_warnings" DROP COLUMN "owner_key";
--> statement-breakpoint
ALTER TABLE "note_reads" DROP COLUMN "root_key";
--> statement-breakpoint
ALTER TABLE "notes" DROP COLUMN "root_key";
--> statement-breakpoint
ALTER TABLE "quota_caps" DROP COLUMN "node";
--> statement-breakpoint
ALTER TABLE "quota_usage" DROP COLUMN "node";
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" DROP COLUMN "node";
--> statement-breakpoint
ALTER TABLE "quota_wakes" DROP COLUMN "node";
--> statement-breakpoint
ALTER TABLE "secrets" DROP COLUMN "owner_kind";
--> statement-breakpoint
ALTER TABLE "secrets" DROP COLUMN "owner_id";
--> statement-breakpoint
ALTER TABLE "service_calls" DROP COLUMN "caller";
--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "owner_key";
--> statement-breakpoint
ALTER TABLE "agent_checks" ADD CONSTRAINT "agent_checks_agent_id_conversations_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_embeddings" ADD CONSTRAINT "agent_embeddings_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_held_notifications" ADD CONSTRAINT "agent_held_notifications_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_held_notifications" ADD CONSTRAINT "agent_held_notifications_agent_id_conversations_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_journals" ADD CONSTRAINT "agent_journals_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_person_settings" ADD CONSTRAINT "agent_person_settings_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_queue" ADD CONSTRAINT "agent_queue_agent_id_conversations_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_timers" ADD CONSTRAINT "agent_timers_agent_id_conversations_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_parent_id_conversations_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_room" FOREIGN KEY ("id","owner") REFERENCES "public"."rooms"("id","person_id") ON DELETE cascade ON UPDATE cascade;
--> statement-breakpoint
ALTER TABLE "earlier_programs" ADD CONSTRAINT "earlier_programs_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "earlier_programs" ADD CONSTRAINT "earlier_programs_oauth_client_id_oauth_clients_id_fk" FOREIGN KEY ("oauth_client_id") REFERENCES "public"."oauth_clients"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guests" ADD CONSTRAINT "guests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_passkey_id_passkeys_id_fk" FOREIGN KEY ("passkey_id") REFERENCES "public"."passkeys"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sign_up_invitations" ADD CONSTRAINT "sign_up_invitations_invited_by_people_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_accounts" ADD CONSTRAINT "connector_accounts_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ADD CONSTRAINT "connector_sign_ins_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ADD CONSTRAINT "connector_sign_ins_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connectors" ADD CONSTRAINT "connectors_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connectors" ADD CONSTRAINT "connectors_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connectors" ADD CONSTRAINT "connectors_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "connectors" ADD CONSTRAINT "connectors_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_person_people_id_fk" FOREIGN KEY ("person") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_conversation_id_rooms_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_background_calls" ADD CONSTRAINT "machine_background_calls_conversation_id_rooms_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_background_calls" ADD CONSTRAINT "machine_background_calls_owner_people_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_endpoints" ADD CONSTRAINT "machine_endpoints_owner_people_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_local_servers" ADD CONSTRAINT "machine_local_servers_owner_people_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_pairings" ADD CONSTRAINT "machine_pairings_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_tasks" ADD CONSTRAINT "machine_tasks_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_tasks" ADD CONSTRAINT "machine_tasks_conversation_id_rooms_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_owner_people_id_fk" FOREIGN KEY ("owner") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_defaults" ADD CONSTRAINT "model_defaults_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_defaults" ADD CONSTRAINT "model_defaults_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_servers" ADD CONSTRAINT "model_servers_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_servers" ADD CONSTRAINT "model_servers_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_servers" ADD CONSTRAINT "model_servers_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_sign_ins" ADD CONSTRAINT "model_sign_ins_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_sign_ins" ADD CONSTRAINT "model_sign_ins_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_sign_ins" ADD CONSTRAINT "model_sign_ins_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_warnings" ADD CONSTRAINT "model_warnings_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "model_warnings" ADD CONSTRAINT "model_warnings_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD CONSTRAINT "note_reads_reader_rooms_id_fk" FOREIGN KEY ("reader") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD CONSTRAINT "note_reads_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD CONSTRAINT "note_reads_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "note_reads" ADD CONSTRAINT "note_reads_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "directory_group_members" ADD CONSTRAINT "directory_group_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "instance_admins" ADD CONSTRAINT "instance_admins_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "setup_tokens" ADD CONSTRAINT "setup_tokens_used_by_people_id_fk" FOREIGN KEY ("used_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "temporary_roles" ADD CONSTRAINT "temporary_roles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "temporary_roles" ADD CONSTRAINT "temporary_roles_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_caps" ADD CONSTRAINT "quota_caps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_caps" ADD CONSTRAINT "quota_caps_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_caps" ADD CONSTRAINT "quota_caps_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_usage" ADD CONSTRAINT "quota_usage_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_usage" ADD CONSTRAINT "quota_usage_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_usage" ADD CONSTRAINT "quota_usage_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" ADD CONSTRAINT "quota_wake_limits_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" ADD CONSTRAINT "quota_wake_limits_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_wake_limits" ADD CONSTRAINT "quota_wake_limits_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_wakes" ADD CONSTRAINT "quota_wakes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_wakes" ADD CONSTRAINT "quota_wakes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "quota_wakes" ADD CONSTRAINT "quota_wakes_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "secrets" ADD CONSTRAINT "secrets_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "secrets" ADD CONSTRAINT "secrets_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "seen_marks" ADD CONSTRAINT "seen_marks_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "seen_marks" ADD CONSTRAINT "seen_marks_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_oauth_client_id_oauth_clients_id_fk" FOREIGN KEY ("oauth_client_id") REFERENCES "public"."oauth_clients"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_person_people_id_fk" FOREIGN KEY ("person") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_things" ADD CONSTRAINT "shelf_things_room_rooms_id_fk" FOREIGN KEY ("room") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shelf_things" ADD CONSTRAINT "shelf_things_folder_shelf_things_id_fk" FOREIGN KEY ("folder") REFERENCES "public"."shelf_things"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_created_by_people_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "agent_embeddings_room" ON "agent_embeddings" USING btree ("room_id");
--> statement-breakpoint
CREATE INDEX "agent_journals_room" ON "agent_journals" USING btree ("room_id");
--> statement-breakpoint
CREATE INDEX "connectors_owner_person" ON "connectors" USING btree ("owner_person_id");
--> statement-breakpoint
CREATE INDEX "connectors_owner_organization" ON "connectors" USING btree ("owner_organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "model_defaults_one" ON "model_defaults" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''));
--> statement-breakpoint
CREATE UNIQUE INDEX "model_warnings_one" ON "model_warnings" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),"provider");
--> statement-breakpoint
CREATE UNIQUE INDEX "note_reads_one" ON "note_reads" USING btree ("reader",coalesce("room_id", ''),coalesce("person_id", ''),coalesce("organization_id", ''),"path");
--> statement-breakpoint
CREATE INDEX "note_reads_room" ON "note_reads" USING btree ("room_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "notes_one" ON "notes" USING btree (coalesce("room_id", ''),coalesce("person_id", ''),coalesce("organization_id", ''),"path");
--> statement-breakpoint
CREATE INDEX "notes_room" ON "notes" USING btree ("room_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "temporary_roles_one" ON "temporary_roles" USING btree (coalesce("organization_id", ''),"person_id","until");
--> statement-breakpoint
CREATE UNIQUE INDEX "quota_caps_node" ON "quota_caps" USING btree (coalesce("organization_id", ''),coalesce("person_id", ''),coalesce("agent_id", ''));
--> statement-breakpoint
CREATE UNIQUE INDEX "quota_usage_node" ON "quota_usage" USING btree (coalesce("organization_id", ''),coalesce("person_id", ''),coalesce("agent_id", ''),"period_start");
--> statement-breakpoint
CREATE INDEX "quota_usage_person" ON "quota_usage" USING btree ("person_id");
--> statement-breakpoint
CREATE INDEX "quota_usage_agent" ON "quota_usage" USING btree ("agent_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "quota_wake_limits_node" ON "quota_wake_limits" USING btree (coalesce("organization_id", ''),coalesce("person_id", ''),coalesce("agent_id", ''));
--> statement-breakpoint
CREATE UNIQUE INDEX "quota_wakes_node" ON "quota_wakes" USING btree (coalesce("organization_id", ''),coalesce("person_id", ''),coalesce("agent_id", ''),"day");
--> statement-breakpoint
CREATE INDEX "seen_marks_room" ON "seen_marks" USING btree ("room_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "service_calls_one" ON "service_calls" USING btree (coalesce("agent_id", ''),coalesce("check_id", ''),coalesce("api_key_id", ''),coalesce("oauth_client_id", ''),"person","call_id");
--> statement-breakpoint
CREATE INDEX "service_calls_agent" ON "service_calls" USING btree ("agent_id");
--> statement-breakpoint
CREATE INDEX "skills_owner_person" ON "skills" USING btree ("owner_person_id");
--> statement-breakpoint
CREATE INDEX "skills_owner_organization" ON "skills" USING btree ("owner_organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "connectors_owner_name" ON "connectors" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),"name");
--> statement-breakpoint
CREATE UNIQUE INDEX "skills_owner_name" ON "skills" USING btree (coalesce("owner_person_id", ''),coalesce("owner_organization_id", ''),"name");
--> statement-breakpoint
ALTER TABLE "earlier_programs" ADD CONSTRAINT "earlier_programs_program" UNIQUE("person_id","api_key_id","oauth_client_id");
--> statement-breakpoint
ALTER TABLE "guests" ADD CONSTRAINT "guests_person_id_unique" UNIQUE("person_id");
--> statement-breakpoint
ALTER TABLE "connectors" ADD CONSTRAINT "connectors_one_owner" CHECK ("owner_person_id" is null or "owner_organization_id" is null);
--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_one_owner" CHECK ("owner_person_id" is null or "owner_organization_id" is null);
