ALTER TABLE "conversations" ADD COLUMN "branch" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "branches" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "earlier" text;--> statement-breakpoint
-- The journal shown so far was the last one a rewrite made (ADR 0061).
UPDATE conversations SET branch = rewrites;
