CREATE TABLE "health_probes" (
	"id" text PRIMARY KEY NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
