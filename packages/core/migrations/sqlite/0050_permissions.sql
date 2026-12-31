CREATE TABLE `agent_connectors` (
	`agent_id` text NOT NULL,
	`connector_id` text NOT NULL,
	PRIMARY KEY(`agent_id`, `connector_id`),
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connector_id`) REFERENCES `connectors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_endpoints` (
	`agent_id` text NOT NULL,
	`endpoint_id` text NOT NULL,
	PRIMARY KEY(`agent_id`, `endpoint_id`),
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `machine_endpoints`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_every` (
	`agent_id` text PRIMARY KEY NOT NULL,
	`connectors` integer NOT NULL,
	`machines` integer NOT NULL,
	`skills` integer NOT NULL,
	`models` integer NOT NULL,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_machines` (
	`agent_id` text NOT NULL,
	`machine_id` text NOT NULL,
	PRIMARY KEY(`agent_id`, `machine_id`),
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`machine_id`) REFERENCES `machines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_models` (
	`agent_id` text NOT NULL,
	`connection_id` text NOT NULL,
	PRIMARY KEY(`agent_id`, `connection_id`),
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `model_connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_skills` (
	`agent_id` text NOT NULL,
	`skill_id` text NOT NULL,
	PRIMARY KEY(`agent_id`, `skill_id`),
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`skill_id`) REFERENCES `skills`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `permissions` (
	`person_id` text,
	`api_key_id` text,
	`oauth_client_id` text,
	`organization_id` text,
	`agent_id` text,
	`connector_id` text,
	`machine_id` text,
	`action` text,
	`answer` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`api_key_id`) REFERENCES `api_keys`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`oauth_client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connector_id`) REFERENCES `connectors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`machine_id`) REFERENCES `machines`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "permissions_level" CHECK(("person_id" is null or "organization_id" is null) and ("person_id" is null or "agent_id" is null) and ("organization_id" is null or "agent_id" is null)),
	CONSTRAINT "permissions_program" CHECK("api_key_id" is null or "oauth_client_id" is null),
	CONSTRAINT "permissions_program_of" CHECK("person_id" is not null or ("api_key_id" is null and "oauth_client_id" is null)),
	CONSTRAINT "permissions_place" CHECK("connector_id" is null or "machine_id" is null),
	CONSTRAINT "permissions_answer" CHECK("answer" in ('no', 'ask', 'yolo'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `permissions_one` ON `permissions` (coalesce("person_id", ''),coalesce("api_key_id", ''),coalesce("oauth_client_id", ''),coalesce("organization_id", ''),coalesce("agent_id", ''),coalesce("connector_id", ''),coalesce("machine_id", ''),coalesce("action", ''));--> statement-breakpoint
CREATE INDEX `permissions_agent` ON `permissions` (`agent_id`);--> statement-breakpoint
CREATE INDEX `permissions_connector` ON `permissions` (`connector_id`);--> statement-breakpoint
CREATE INDEX `permissions_machine` ON `permissions` (`machine_id`);--> statement-breakpoint
CREATE TABLE `yolo_warnings` (
	`person_id` text PRIMARY KEY NOT NULL,
	`warned_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
