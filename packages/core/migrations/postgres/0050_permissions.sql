CREATE TABLE "agent_connectors" (
	"agent_id" text NOT NULL,
	"connector_id" text NOT NULL,
	CONSTRAINT "agent_connectors_agent_id_connector_id_pk" PRIMARY KEY("agent_id","connector_id")
);
--> statement-breakpoint
CREATE TABLE "agent_endpoints" (
	"agent_id" text NOT NULL,
	"endpoint_id" text NOT NULL,
	CONSTRAINT "agent_endpoints_agent_id_endpoint_id_pk" PRIMARY KEY("agent_id","endpoint_id")
);
--> statement-breakpoint
CREATE TABLE "agent_every" (
	"agent_id" text PRIMARY KEY NOT NULL,
	"connectors" boolean NOT NULL,
	"machines" boolean NOT NULL,
	"skills" boolean NOT NULL,
	"models" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_machines" (
	"agent_id" text NOT NULL,
	"machine_id" text NOT NULL,
	CONSTRAINT "agent_machines_agent_id_machine_id_pk" PRIMARY KEY("agent_id","machine_id")
);
--> statement-breakpoint
CREATE TABLE "agent_models" (
	"agent_id" text NOT NULL,
	"connection_id" text NOT NULL,
	CONSTRAINT "agent_models_agent_id_connection_id_pk" PRIMARY KEY("agent_id","connection_id")
);
--> statement-breakpoint
CREATE TABLE "agent_skills" (
	"agent_id" text NOT NULL,
	"skill_id" text NOT NULL,
	CONSTRAINT "agent_skills_agent_id_skill_id_pk" PRIMARY KEY("agent_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"person_id" text,
	"api_key_id" text,
	"oauth_client_id" text,
	"organization_id" text,
	"agent_id" text,
	"connector_id" text,
	"machine_id" text,
	"action" text,
	"answer" text NOT NULL,
	CONSTRAINT "permissions_level" CHECK (("person_id" is null or "organization_id" is null) and ("person_id" is null or "agent_id" is null) and ("organization_id" is null or "agent_id" is null)),
	CONSTRAINT "permissions_program" CHECK ("api_key_id" is null or "oauth_client_id" is null),
	CONSTRAINT "permissions_program_of" CHECK ("person_id" is not null or ("api_key_id" is null and "oauth_client_id" is null)),
	CONSTRAINT "permissions_place" CHECK ("connector_id" is null or "machine_id" is null),
	CONSTRAINT "permissions_answer" CHECK ("answer" in ('no', 'ask', 'yolo'))
);
--> statement-breakpoint
CREATE TABLE "yolo_warnings" (
	"person_id" text PRIMARY KEY NOT NULL,
	"warned_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_connectors" ADD CONSTRAINT "agent_connectors_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_connectors" ADD CONSTRAINT "agent_connectors_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_endpoints" ADD CONSTRAINT "agent_endpoints_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_endpoints" ADD CONSTRAINT "agent_endpoints_endpoint_id_machine_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."machine_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_every" ADD CONSTRAINT "agent_every_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_machines" ADD CONSTRAINT "agent_machines_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_machines" ADD CONSTRAINT "agent_machines_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_models" ADD CONSTRAINT "agent_models_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_models" ADD CONSTRAINT "agent_models_connection_id_model_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."model_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_skills" ADD CONSTRAINT "agent_skills_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_skills" ADD CONSTRAINT "agent_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_oauth_client_id_oauth_clients_id_fk" FOREIGN KEY ("oauth_client_id") REFERENCES "public"."oauth_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_agent_id_rooms_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "public"."connectors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "permissions" ADD CONSTRAINT "permissions_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "yolo_warnings" ADD CONSTRAINT "yolo_warnings_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "permissions_one" ON "permissions" USING btree (coalesce("person_id", ''),coalesce("api_key_id", ''),coalesce("oauth_client_id", ''),coalesce("organization_id", ''),coalesce("agent_id", ''),coalesce("connector_id", ''),coalesce("machine_id", ''),coalesce("action", ''));--> statement-breakpoint
CREATE INDEX "permissions_agent" ON "permissions" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "permissions_connector" ON "permissions" USING btree ("connector_id");--> statement-breakpoint
CREATE INDEX "permissions_machine" ON "permissions" USING btree ("machine_id");