CREATE TABLE "service_calls" (
	"caller" text NOT NULL,
	"call_id" text NOT NULL,
	"person" text NOT NULL,
	"service" text NOT NULL,
	"input" text NOT NULL,
	"status" text NOT NULL,
	"wait" text,
	"state" text,
	"reason" text,
	"result" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "service_calls_caller_call_id_pk" PRIMARY KEY("caller","call_id")
);
--> statement-breakpoint
CREATE INDEX "service_calls_person_status" ON "service_calls" USING btree ("person","status");