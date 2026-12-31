PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_permissions` (
	`person_id` text,
	`api_key_id` text,
	`oauth_client_id` text,
	`organization_id` text,
	`agent_id` text,
	`connector_id` text,
	`machine_id` text,
	`endpoint_id` text,
	`action` text,
	`answer` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`api_key_id`) REFERENCES `api_keys`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`oauth_client_id`) REFERENCES `oauth_clients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connector_id`) REFERENCES `connectors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`machine_id`) REFERENCES `machines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`endpoint_id`) REFERENCES `machine_endpoints`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "permissions_level" CHECK(("person_id" is null or "organization_id" is null) and ("person_id" is null or "agent_id" is null) and ("organization_id" is null or "agent_id" is null)),
	CONSTRAINT "permissions_program" CHECK("api_key_id" is null or "oauth_client_id" is null),
	CONSTRAINT "permissions_program_of" CHECK("person_id" is not null or ("api_key_id" is null and "oauth_client_id" is null)),
	CONSTRAINT "permissions_place" CHECK(("connector_id" is null or "machine_id" is null) and ("connector_id" is null or "endpoint_id" is null) and ("machine_id" is null or "endpoint_id" is null)),
	CONSTRAINT "permissions_answer" CHECK("answer" in ('no', 'ask', 'yolo'))
);
--> statement-breakpoint
INSERT INTO `__new_permissions`("person_id", "api_key_id", "oauth_client_id", "organization_id", "agent_id", "connector_id", "machine_id", "endpoint_id", "action", "answer") SELECT "person_id", "api_key_id", "oauth_client_id", "organization_id", "agent_id", "connector_id", "machine_id", NULL, "action", "answer" FROM `permissions`;--> statement-breakpoint
DROP TABLE `permissions`;--> statement-breakpoint
ALTER TABLE `__new_permissions` RENAME TO `permissions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `permissions_one` ON `permissions` (coalesce("person_id", ''),coalesce("api_key_id", ''),coalesce("oauth_client_id", ''),coalesce("organization_id", ''),coalesce("agent_id", ''),coalesce("connector_id", ''),coalesce("machine_id", ''),coalesce("endpoint_id", ''),coalesce("action", ''));--> statement-breakpoint
CREATE INDEX `permissions_agent` ON `permissions` (`agent_id`);--> statement-breakpoint
CREATE INDEX `permissions_connector` ON `permissions` (`connector_id`);--> statement-breakpoint
CREATE INDEX `permissions_machine` ON `permissions` (`machine_id`);--> statement-breakpoint
CREATE INDEX `permissions_endpoint` ON `permissions` (`endpoint_id`);