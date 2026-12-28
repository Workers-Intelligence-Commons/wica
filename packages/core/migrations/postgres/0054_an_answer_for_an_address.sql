ALTER TABLE "permissions" DROP CONSTRAINT "permissions_place";--> statement-breakpoint
DROP INDEX "permissions_one";--> statement-breakpoint
ALTER TABLE "permissions" ADD COLUMN "endpoint_id" text;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_endpoint_id_machine_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."machine_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "permissions_endpoint" ON "permissions" USING btree ("endpoint_id");--> statement-breakpoint
CREATE UNIQUE INDEX "permissions_one" ON "permissions" USING btree (coalesce("person_id", ''),coalesce("api_key_id", ''),coalesce("oauth_client_id", ''),coalesce("organization_id", ''),coalesce("agent_id", ''),coalesce("connector_id", ''),coalesce("machine_id", ''),coalesce("endpoint_id", ''),coalesce("action", ''));--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_place" CHECK (("connector_id" is null or "machine_id" is null) and ("connector_id" is null or "endpoint_id" is null) and ("machine_id" is null or "endpoint_id" is null));