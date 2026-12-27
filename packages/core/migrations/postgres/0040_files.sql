CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"person" text NOT NULL,
	"conversation_id" text NOT NULL,
	"origin" text NOT NULL,
	"name" text NOT NULL,
	"media_type" text NOT NULL,
	"size" bigint NOT NULL,
	"state" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "files_conversation" ON "files" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "files_state" ON "files" USING btree ("state","id");