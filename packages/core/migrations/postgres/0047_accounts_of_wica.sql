CREATE TABLE "passkeys" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"name" text NOT NULL,
	"public_key" text NOT NULL,
	"counter" integer NOT NULL,
	"transports" text NOT NULL,
	"verified" boolean NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "passwords" (
	"person_id" text PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"hash" text NOT NULL,
	"changed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scim_users" (
	"person_id" text PRIMARY KEY NOT NULL,
	"user_name" text NOT NULL,
	"external_id" text,
	CONSTRAINT "scim_users_user_name_unique" UNIQUE("user_name")
);
--> statement-breakpoint
CREATE TABLE "sign_in_proofs" (
	"hash" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"person_id" text,
	"email" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sign_in_tries" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "identities" ADD COLUMN "ask_again_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "passkey_id" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "deactivated_by" text;--> statement-breakpoint
ALTER TABLE "passkeys" ADD CONSTRAINT "passkeys_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwords" ADD CONSTRAINT "passwords_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scim_users" ADD CONSTRAINT "scim_users_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_proofs" ADD CONSTRAINT "sign_in_proofs_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "passkeys_person" ON "passkeys" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "passwords_address" ON "passwords" USING btree ("address");--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_email_unique" UNIQUE("email");
--> statement-breakpoint
-- The accounts belong to Wica (ADR 0081): an address its owner confirmed is the person's, one that two
-- people share through other ways in is neither's, and passwords and passkeys keep working.
UPDATE "people" SET "email" = (
	SELECT lower(u.email) FROM identities i JOIN auth_users u ON u.id = i.subject
	WHERE i.provider = 'accounts' AND i.person_id = people.id AND u.email_verified = true
	ORDER BY i.linked_at LIMIT 1
);
--> statement-breakpoint
UPDATE "people" SET "email" = (
	SELECT min(i.email) FROM identities i
	WHERE i.person_id = people.id AND i.email IS NOT NULL
		AND NOT EXISTS (SELECT 1 FROM identities o WHERE o.email = i.email AND o.person_id <> i.person_id)
		AND NOT EXISTS (SELECT 1 FROM people p WHERE p.email = i.email)
) WHERE "email" IS NULL;
--> statement-breakpoint
INSERT INTO "passwords" (person_id, address, hash, changed_at)
SELECT i.person_id, lower(u.email),
	'scrypt$16384$16$1$' || replace(a.password, ':', '$'), a.updated_at
FROM identities i
JOIN auth_users u ON u.id = i.subject
JOIN auth_accounts a ON a.user_id = u.id
WHERE i.provider = 'accounts' AND a.provider_id = 'credential' AND a.password IS NOT NULL
ORDER BY i.linked_at
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "passkeys" (id, person_id, name, public_key, counter, transports, verified, created_at)
SELECT k.credential_id, i.person_id, coalesce(k.name, 'Passkey'), k.public_key, k.counter,
	coalesce(k.transports, ''), false, coalesce(k.created_at, i.linked_at)
FROM identities i JOIN auth_passkeys k ON k.user_id = i.subject
WHERE i.provider = 'accounts'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "identities" (provider, subject, person_id, linked_at)
SELECT 'wica', person_id, person_id, min(linked_at) FROM identities
WHERE provider = 'accounts' GROUP BY person_id;
--> statement-breakpoint
-- The former SCIM took care of everyone known by the way in it was set for, under the name that way
-- gave them: the directory finds them again by it. The identifier it has for them comes from it, since
-- a name proves nothing to another SSO.
INSERT INTO "scim_users" (person_id, user_name)
SELECT person_id, subject FROM identities WHERE provider IN ('oidc', 'saml', 'ldap')
ORDER BY linked_at
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DELETE FROM "identities" WHERE provider <> 'wica';
--> statement-breakpoint
UPDATE "people" SET "deactivated_by" = 'scim' WHERE "deactivated_at" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "auth_accounts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_passkeys" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_sessions" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_users" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_verifications" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "auth_accounts" CASCADE;--> statement-breakpoint
DROP TABLE "auth_passkeys" CASCADE;--> statement-breakpoint
DROP TABLE "auth_sessions" CASCADE;--> statement-breakpoint
DROP TABLE "auth_users" CASCADE;--> statement-breakpoint
DROP TABLE "auth_verifications" CASCADE;--> statement-breakpoint
DROP INDEX "identities_email";--> statement-breakpoint
DROP INDEX "identities_person";--> statement-breakpoint
CREATE UNIQUE INDEX "identities_person" ON "identities" USING btree ("person_id","provider");--> statement-breakpoint
ALTER TABLE "identities" DROP COLUMN "email";
