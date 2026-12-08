CREATE TABLE "agent_embeddings" (
	"conversation_id" text NOT NULL,
	"item_id" text NOT NULL,
	"vector" text NOT NULL,
	CONSTRAINT "agent_embeddings_conversation_id_item_id_pk" PRIMARY KEY("conversation_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "agent_held_notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"urgency" text NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_journals" (
	"conversation_id" text PRIMARY KEY NOT NULL,
	"last_id" text NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_lineage_budgets" (
	"tree" text PRIMARY KEY NOT NULL,
	"spent" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_lineage_questions" (
	"asker" text NOT NULL,
	"call_id" text NOT NULL,
	"addressee" text NOT NULL,
	"mode" text NOT NULL,
	CONSTRAINT "agent_lineage_questions_asker_call_id_pk" PRIMARY KEY("asker","call_id")
);
--> statement-breakpoint
CREATE TABLE "agent_lineage_results" (
	"conversation_id" text NOT NULL,
	"call_id" text NOT NULL,
	"result" text NOT NULL,
	CONSTRAINT "agent_lineage_results_conversation_id_call_id_pk" PRIMARY KEY("conversation_id","call_id")
);
--> statement-breakpoint
CREATE TABLE "agent_person_settings" (
	"person_id" text PRIMARY KEY NOT NULL,
	"notifications" text,
	"rules" text
);
--> statement-breakpoint
CREATE TABLE "agent_queue" (
	"agent_id" text NOT NULL,
	"seq" integer NOT NULL,
	"key" text,
	"wake" text NOT NULL,
	"queued_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_queue_agent_id_seq_pk" PRIMARY KEY("agent_id","seq")
);
--> statement-breakpoint
CREATE TABLE "agent_timers" (
	"agent_id" text NOT NULL,
	"id" text NOT NULL,
	"set_by" text NOT NULL,
	"note" text NOT NULL,
	"next_at" timestamp with time zone NOT NULL,
	"every_ms" bigint,
	CONSTRAINT "agent_timers_agent_id_id_pk" PRIMARY KEY("agent_id","id")
);
--> statement-breakpoint
CREATE TABLE "agents" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"organization_id" text,
	"kind" text NOT NULL,
	"parent_id" text,
	"name" text NOT NULL,
	"instructions" text NOT NULL,
	"model" text,
	"tool_mode" text NOT NULL,
	"stopped" boolean NOT NULL,
	"webhook_token" text,
	"promoted_to" text,
	"created_at" timestamp with time zone NOT NULL,
	"memory" text NOT NULL,
	"queue_seq" integer NOT NULL,
	"claim_holder" text,
	"claim_until" timestamp with time zone,
	"stop_requested" boolean NOT NULL
);
--> statement-breakpoint
CREATE INDEX "agent_held_notifications_until" ON "agent_held_notifications" USING btree ("until");--> statement-breakpoint
CREATE INDEX "agent_lineage_questions_addressee" ON "agent_lineage_questions" USING btree ("addressee");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_queue_key" ON "agent_queue" USING btree ("agent_id","key");--> statement-breakpoint
CREATE INDEX "agent_timers_next" ON "agent_timers" USING btree ("next_at");--> statement-breakpoint
CREATE INDEX "agents_owner_kind" ON "agents" USING btree ("owner","kind");--> statement-breakpoint
CREATE INDEX "agents_parent" ON "agents" USING btree ("parent_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agents_webhook_token" ON "agents" USING btree ("webhook_token");