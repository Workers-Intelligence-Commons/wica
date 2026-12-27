CREATE TABLE "model_servers" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_key" text NOT NULL,
	"name" text NOT NULL,
	"base_url" text NOT NULL,
	"api" text NOT NULL,
	"machine_id" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
-- ADR 0045: Wica no longer signs in to Claude subscriptions, and deletes the Anthropic subscription
-- credentials it holds. Every Anthropic sign-in Wica kept was such a subscription; an API key stays.
DELETE FROM "secrets" WHERE "name" = 'model:anthropic' AND "kind" = 'oauth';
