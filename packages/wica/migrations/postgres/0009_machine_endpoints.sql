CREATE TABLE "machine_endpoints" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "machine_endpoints_owner" ON "machine_endpoints" USING btree ("owner");