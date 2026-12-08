CREATE TABLE "connector_sign_ins" (
	"state" text PRIMARY KEY NOT NULL,
	"connector_id" text NOT NULL,
	"person_id" text NOT NULL,
	"verifier" text NOT NULL,
	"redirect_url" text NOT NULL,
	"client_id" text NOT NULL,
	"discovery" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connectors" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"owner_key" text NOT NULL,
	"visibility_key" text NOT NULL,
	"auth" text NOT NULL,
	"status" text NOT NULL,
	"client_token_url" text,
	"client_id" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connector_sign_ins" ADD CONSTRAINT "connector_sign_ins_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connectors_owner_name" ON "connectors" USING btree ("owner_key","name");--> statement-breakpoint
CREATE INDEX "connectors_visibility" ON "connectors" USING btree ("visibility_key");