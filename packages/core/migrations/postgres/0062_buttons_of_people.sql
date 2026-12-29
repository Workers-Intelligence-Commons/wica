CREATE TABLE "own_buttons" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"room" text NOT NULL,
	"name" text NOT NULL,
	"text" text NOT NULL,
	"made_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "own_buttons" ADD CONSTRAINT "own_buttons_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "own_buttons_person" ON "own_buttons" USING btree ("person_id","made_at");--> statement-breakpoint
CREATE INDEX "own_buttons_room" ON "own_buttons" USING btree ("room");