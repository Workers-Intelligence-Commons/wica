CREATE TABLE "shelf_saves" (
	"thing" text NOT NULL,
	"action" text NOT NULL,
	CONSTRAINT "shelf_saves_thing_action_pk" PRIMARY KEY("thing","action")
);
--> statement-breakpoint
CREATE TABLE "shelf_things" (
	"id" text PRIMARY KEY NOT NULL,
	"room" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"folder" text,
	"source" text,
	"file_id" text,
	"media_type" text,
	"size" bigint,
	"revision" integer NOT NULL,
	"version" integer NOT NULL,
	"by" text NOT NULL,
	"excerpt" text NOT NULL,
	"body" text,
	"data" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"taken_at" timestamp with time zone,
	"opened_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "shelf_versions" (
	"thing" text NOT NULL,
	"version" integer NOT NULL,
	"text" text NOT NULL,
	"by" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "shelf_versions_thing_version_pk" PRIMARY KEY("thing","version")
);
--> statement-breakpoint
ALTER TABLE "shelf_saves" ADD CONSTRAINT "shelf_saves_thing_shelf_things_id_fk" FOREIGN KEY ("thing") REFERENCES "public"."shelf_things"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelf_versions" ADD CONSTRAINT "shelf_versions_thing_shelf_things_id_fk" FOREIGN KEY ("thing") REFERENCES "public"."shelf_things"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shelf_things_room" ON "shelf_things" USING btree ("room");--> statement-breakpoint
CREATE INDEX "shelf_things_taken" ON "shelf_things" USING btree ("taken_at");--> statement-breakpoint
CREATE UNIQUE INDEX "shelf_things_source" ON "shelf_things" USING btree ("room","source");