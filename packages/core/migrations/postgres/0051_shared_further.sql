ALTER TABLE "agent_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "channel_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "connector_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "machine_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "model_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shelf_folder_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "skill_access" ADD COLUMN "from_access" boolean DEFAULT false NOT NULL;