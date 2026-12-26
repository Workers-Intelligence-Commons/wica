CREATE TABLE "seen_marks" (
	"person_id" text NOT NULL,
	"journal" text NOT NULL,
	"up_to" integer NOT NULL,
	"alone" text NOT NULL,
	CONSTRAINT "seen_marks_person_id_journal_pk" PRIMARY KEY("person_id","journal")
);
