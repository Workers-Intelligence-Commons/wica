CREATE TABLE "settings" (
	"name" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"version" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_embeddings" ADD COLUMN "source" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "place" text DEFAULT 'here' NOT NULL;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "copy" text;