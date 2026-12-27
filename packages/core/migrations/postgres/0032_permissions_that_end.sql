CREATE TABLE "temporary_roles" (
	"organization_id" text NOT NULL,
	"person_id" text NOT NULL,
	"role" text NOT NULL,
	"until" timestamp with time zone NOT NULL,
	CONSTRAINT "temporary_roles_organization_id_person_id_pk" PRIMARY KEY("organization_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "temporary_grants" text;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "theme" text;--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "rights" text;--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "joint" boolean DEFAULT false NOT NULL;