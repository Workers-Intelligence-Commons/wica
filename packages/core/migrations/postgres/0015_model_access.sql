CREATE TABLE "model_sign_ins" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_key" text NOT NULL,
	"provider" text NOT NULL,
	"person_id" text NOT NULL,
	"waiting" boolean NOT NULL,
	"answer" text,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_warnings" (
	"owner_key" text NOT NULL,
	"provider" text NOT NULL,
	"warned_at" timestamp with time zone NOT NULL,
	CONSTRAINT "model_warnings_owner_key_provider_pk" PRIMARY KEY("owner_key","provider")
);
