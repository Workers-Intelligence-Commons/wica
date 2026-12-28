ALTER TABLE "machine_background_calls" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "machine_tasks" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "service_calls" ADD COLUMN "asked_by" text;--> statement-breakpoint
ALTER TABLE "shelf_things" ADD COLUMN "asked_by" jsonb;