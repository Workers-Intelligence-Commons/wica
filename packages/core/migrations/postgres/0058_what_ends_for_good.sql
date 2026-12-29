CREATE TABLE "link_removals" (
	"link_id" text NOT NULL,
	"person_id" text NOT NULL,
	CONSTRAINT "link_removals_link_id_person_id_pk" PRIMARY KEY("link_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "former_usernames" (
	"username" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "link_removals" ADD CONSTRAINT "link_removals_link_id_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."links"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_removals" ADD CONSTRAINT "link_removals_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "former_usernames" ADD CONSTRAINT "former_usernames_key_usernames_key_fk" FOREIGN KEY ("key") REFERENCES "public"."usernames"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "link_removals_person" ON "link_removals" USING btree ("person_id");