CREATE TABLE "machine_local_servers" (
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"command" text NOT NULL,
	"args" text NOT NULL,
	CONSTRAINT "machine_local_servers_owner_name_pk" PRIMARY KEY("owner","name")
);
--> statement-breakpoint
CREATE TABLE "machine_pairings" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"secret_hash" text NOT NULL,
	"name" text NOT NULL,
	"suite" text NOT NULL,
	"public_key" text NOT NULL,
	"description" text,
	"callback" text,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"machine_id" text
);
--> statement-breakpoint
CREATE TABLE "machine_tasks" (
	"machine_id" text NOT NULL,
	"task_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"boot_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "machine_tasks_machine_id_task_id_pk" PRIMARY KEY("machine_id","task_id")
);
--> statement-breakpoint
CREATE TABLE "machines" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"suite" text NOT NULL,
	"public_key" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone,
	"boot_id" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "machine_pairings_code" ON "machine_pairings" USING btree ("code");--> statement-breakpoint
CREATE INDEX "machines_owner" ON "machines" USING btree ("owner");