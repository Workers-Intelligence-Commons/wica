CREATE TABLE "sync_changes" (
	"stream" text NOT NULL,
	"position" integer NOT NULL,
	"key" text NOT NULL,
	"value" text,
	CONSTRAINT "sync_changes_stream_position_pk" PRIMARY KEY("stream","position")
);
--> statement-breakpoint
CREATE TABLE "sync_entries" (
	"stream" text NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"value" text NOT NULL,
	CONSTRAINT "sync_entries_stream_key_pk" PRIMARY KEY("stream","key")
);
--> statement-breakpoint
CREATE TABLE "sync_streams" (
	"stream" text PRIMARY KEY NOT NULL,
	"head" integer NOT NULL,
	"floor" integer NOT NULL
);
