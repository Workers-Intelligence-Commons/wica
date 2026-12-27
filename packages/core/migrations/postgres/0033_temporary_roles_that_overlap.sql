ALTER TABLE "temporary_roles" DROP CONSTRAINT "temporary_roles_organization_id_person_id_pk";--> statement-breakpoint
ALTER TABLE "temporary_roles" ADD CONSTRAINT "temporary_roles_organization_id_person_id_until_pk" PRIMARY KEY("organization_id","person_id","until");--> statement-breakpoint
ALTER TABLE "temporary_roles" ADD COLUMN "set_at" timestamp with time zone DEFAULT 'epoch' NOT NULL;--> statement-breakpoint
ALTER TABLE "temporary_roles" ALTER COLUMN "set_at" DROP DEFAULT;