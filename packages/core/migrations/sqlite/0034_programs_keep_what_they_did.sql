CREATE TABLE `earlier_programs` (
	`person_id` text NOT NULL,
	`program` text NOT NULL,
	`name` text NOT NULL,
	`rights` text NOT NULL,
	PRIMARY KEY(`person_id`, `program`),
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- A program connected before its calls followed the rules on tool calls (ADR 0056) goes on sending
-- messages and setting timers without asking. Its credential is here and the rules of its person may
-- live in another storage, so it is listed here, and the code that reads the rules writes its rule.
INSERT INTO earlier_programs (person_id, program, name, rights)
SELECT person_id, program, min(name), group_concat(rights, ' ')
FROM (
	SELECT person_id, 'key:' || id AS program, name, rights FROM api_keys WHERE revoked_at IS NULL
	UNION
	SELECT t.person_id, 'client:' || c.id, c.name, t.rights
	FROM oauth_tokens t JOIN oauth_clients c ON c.id = t.client_id
	WHERE c.id <> 'wica-command-line'
) AS programs
GROUP BY person_id, program;
