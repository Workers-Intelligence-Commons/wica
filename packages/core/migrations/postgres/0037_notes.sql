CREATE TABLE "note_reads" (
	"reader" text NOT NULL,
	"root_key" text NOT NULL,
	"path" text NOT NULL,
	"version" integer NOT NULL,
	CONSTRAINT "note_reads_reader_root_key_path_pk" PRIMARY KEY("reader","root_key","path")
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"root_key" text NOT NULL,
	"path" text NOT NULL,
	"text" text NOT NULL,
	"links" text NOT NULL,
	"version" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "notes_root_key_path_pk" PRIMARY KEY("root_key","path")
);
