PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_temporary_roles` (
	`organization_id` text NOT NULL,
	`person_id` text NOT NULL,
	`role` text NOT NULL,
	`until` integer NOT NULL,
	`set_at` integer NOT NULL,
	PRIMARY KEY(`organization_id`, `person_id`, `until`)
);
--> statement-breakpoint
INSERT INTO `__new_temporary_roles`("organization_id", "person_id", "role", "until", "set_at") SELECT "organization_id", "person_id", "role", "until", 0 FROM `temporary_roles`;--> statement-breakpoint
DROP TABLE `temporary_roles`;--> statement-breakpoint
ALTER TABLE `__new_temporary_roles` RENAME TO `temporary_roles`;--> statement-breakpoint
PRAGMA foreign_keys=ON;