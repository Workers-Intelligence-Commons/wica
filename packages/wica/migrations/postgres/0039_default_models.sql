CREATE TABLE "model_defaults" (
	"owner_key" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"reasoning" text
);
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "reasoning" text;