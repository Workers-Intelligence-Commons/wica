CREATE TABLE "said_journals" (
	"journal" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"up_to" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "said_messages" (
	"journal" text NOT NULL,
	"item" text NOT NULL,
	"room_id" text NOT NULL,
	"at" text NOT NULL,
	"author" text NOT NULL,
	"sender" text,
	"words" text NOT NULL,
	"folded" text NOT NULL,
	CONSTRAINT "said_messages_journal_item_pk" PRIMARY KEY("journal","item")
);
--> statement-breakpoint
ALTER TABLE "said_journals" ADD CONSTRAINT "said_journals_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "said_messages" ADD CONSTRAINT "said_messages_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "said_journals_room" ON "said_journals" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "said_messages_room" ON "said_messages" USING btree ("room_id");