ALTER TABLE "connector_sign_ins" ADD COLUMN "server_url" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "machine_background_calls" ADD COLUMN "holder" text;--> statement-breakpoint
ALTER TABLE "machine_background_calls" ADD COLUMN "held_until" timestamp with time zone;