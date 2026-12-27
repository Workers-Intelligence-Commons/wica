CREATE TABLE "agent_checks" (
	"agent_id" text NOT NULL,
	"id" text NOT NULL,
	"note" text NOT NULL,
	"script" text NOT NULL,
	"every_ms" bigint NOT NULL,
	"next_at" timestamp with time zone,
	"trust" text NOT NULL,
	"remembered" text,
	"failures" integer NOT NULL,
	"last" text,
	"run" text,
	"version" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "agent_checks_agent_id_id_pk" PRIMARY KEY("agent_id","id")
);
--> statement-breakpoint
ALTER TABLE "agent_timers" ADD COLUMN "moved_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_timers" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "agent_checks_next" ON "agent_checks" USING btree ("next_at");