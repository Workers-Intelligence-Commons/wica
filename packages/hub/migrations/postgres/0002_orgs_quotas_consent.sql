CREATE TABLE "consent_events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "consent_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"person_id" text NOT NULL,
	"consent_id" text NOT NULL,
	"kind" text NOT NULL,
	"version" text,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contributions" (
	"conversation_id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"version" text NOT NULL,
	"contributed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instance_admins" (
	"person_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"organization_id" text NOT NULL,
	"person_id" text NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "memberships_organization_id_person_id_pk" PRIMARY KEY("organization_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quota_caps" (
	"node" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"value" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quota_usage" (
	"node" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"amount" double precision NOT NULL,
	CONSTRAINT "quota_usage_node_period_start_pk" PRIMARY KEY("node","period_start")
);
--> statement-breakpoint
CREATE TABLE "quota_wake_limits" (
	"node" text PRIMARY KEY NOT NULL,
	"daily" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quota_wakes" (
	"node" text NOT NULL,
	"day" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "quota_wakes_node_day_pk" PRIMARY KEY("node","day")
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;