CREATE TABLE "skills" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"body" text NOT NULL,
	"owner_key" text NOT NULL,
	"visibility_key" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "skills_owner_name" ON "skills" USING btree ("owner_key","name");--> statement-breakpoint
CREATE INDEX "skills_visibility" ON "skills" USING btree ("visibility_key");