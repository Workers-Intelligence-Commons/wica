CREATE TABLE "machine_background_calls" (
	"conversation_id" text NOT NULL,
	"call_id" text NOT NULL,
	"owner" text NOT NULL,
	"tool" text NOT NULL,
	"input" text NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "machine_background_calls_conversation_id_call_id_pk" PRIMARY KEY("conversation_id","call_id")
);
