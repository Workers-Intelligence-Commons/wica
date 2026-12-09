CREATE TABLE "permission_rules" (
	"level" text PRIMARY KEY NOT NULL,
	"rules" text NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setup_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"used_by" text
);
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "machines" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "skills" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "models" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "rules" text;--> statement-breakpoint
INSERT INTO "people" ("id", "name", "created_at") SELECT 'guest:' || "id", 'Guest', "created_at" FROM "guests" ON CONFLICT ("id") DO NOTHING;
