CREATE TABLE "earlier_programs" (
	"person_id" text NOT NULL,
	"program" text NOT NULL,
	"name" text NOT NULL,
	"rights" text NOT NULL,
	CONSTRAINT "earlier_programs_person_id_program_pk" PRIMARY KEY("person_id","program")
);
--> statement-breakpoint
ALTER TABLE "earlier_programs" ADD CONSTRAINT "earlier_programs_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- A program connected before its calls followed the rules on tool calls (ADR 0056) goes on sending
-- messages and setting timers without asking. Its credential is here and the rules of its person may
-- live in another storage, so it is listed here, and the code that reads the rules writes its rule.
INSERT INTO earlier_programs (person_id, program, name, rights)
SELECT person_id, program, min(name), string_agg(rights, ' ')
FROM (
	SELECT person_id, 'key:' || id AS program, name, rights FROM api_keys WHERE revoked_at IS NULL
	UNION
	SELECT t.person_id, 'client:' || c.id, c.name, t.rights
	FROM oauth_tokens t JOIN oauth_clients c ON c.id = t.client_id
	WHERE c.id <> 'wica-command-line'
) AS programs
GROUP BY person_id, program;
