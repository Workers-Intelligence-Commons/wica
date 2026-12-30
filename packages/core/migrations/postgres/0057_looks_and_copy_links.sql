CREATE TABLE "gifts" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"room_id" text NOT NULL,
	"made_by" text NOT NULL,
	"parts" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "gifts_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "look" text;--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_made_by_people_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gifts_room" ON "gifts" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "gifts_made_by" ON "gifts" USING btree ("made_by");