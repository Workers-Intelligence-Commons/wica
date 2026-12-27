-- Only the text for contributing could be withdrawn: what a withdrawal ended goes with it, so that
-- it does not come back in force.
DELETE FROM `consent_events` WHERE EXISTS (
	SELECT 1 FROM `consent_events` AS `later`
	WHERE `later`.`person_id` = `consent_events`.`person_id`
		AND `later`.`consent_id` = `consent_events`.`consent_id`
		AND `later`.`kind` = 'withdraw'
		AND `later`.`id` >= `consent_events`.`id`
);--> statement-breakpoint
DROP TABLE `contributions`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_consent_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`person_id` text NOT NULL,
	`consent_id` text NOT NULL,
	`version` text NOT NULL,
	`at` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_consent_events`("id", "person_id", "consent_id", "version", "at") SELECT "id", "person_id", "consent_id", "version", "at" FROM `consent_events`;--> statement-breakpoint
DROP TABLE `consent_events`;--> statement-breakpoint
ALTER TABLE `__new_consent_events` RENAME TO `consent_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;