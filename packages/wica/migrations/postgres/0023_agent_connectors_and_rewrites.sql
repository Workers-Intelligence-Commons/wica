ALTER TABLE "conversations" ADD COLUMN "rewrites" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "connectors" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "tools_changed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "conversations" SET "connectors" = '[]' WHERE "agent" IS NOT NULL;