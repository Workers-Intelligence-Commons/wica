CREATE TABLE `agent_embeddings` (
	`conversation_id` text NOT NULL,
	`item_id` text NOT NULL,
	`vector` text NOT NULL,
	PRIMARY KEY(`conversation_id`, `item_id`)
);
--> statement-breakpoint
CREATE TABLE `agent_held_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`agent_id` text NOT NULL,
	`title` text NOT NULL,
	`text` text NOT NULL,
	`urgency` text NOT NULL,
	`until` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `agent_held_notifications_until` ON `agent_held_notifications` (`until`);--> statement-breakpoint
CREATE TABLE `agent_journals` (
	`conversation_id` text PRIMARY KEY NOT NULL,
	`last_id` text NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_lineage_budgets` (
	`tree` text PRIMARY KEY NOT NULL,
	`spent` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `agent_lineage_questions` (
	`asker` text NOT NULL,
	`call_id` text NOT NULL,
	`addressee` text NOT NULL,
	`mode` text NOT NULL,
	PRIMARY KEY(`asker`, `call_id`)
);
--> statement-breakpoint
CREATE INDEX `agent_lineage_questions_addressee` ON `agent_lineage_questions` (`addressee`);--> statement-breakpoint
CREATE TABLE `agent_lineage_results` (
	`conversation_id` text NOT NULL,
	`call_id` text NOT NULL,
	`result` text NOT NULL,
	PRIMARY KEY(`conversation_id`, `call_id`)
);
--> statement-breakpoint
CREATE TABLE `agent_person_settings` (
	`person_id` text PRIMARY KEY NOT NULL,
	`notifications` text,
	`rules` text
);
--> statement-breakpoint
CREATE TABLE `agent_queue` (
	`agent_id` text NOT NULL,
	`seq` integer NOT NULL,
	`key` text,
	`wake` text NOT NULL,
	`queued_at` integer NOT NULL,
	PRIMARY KEY(`agent_id`, `seq`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_queue_key` ON `agent_queue` (`agent_id`,`key`);--> statement-breakpoint
CREATE TABLE `agent_timers` (
	`agent_id` text NOT NULL,
	`id` text NOT NULL,
	`set_by` text NOT NULL,
	`note` text NOT NULL,
	`next_at` integer NOT NULL,
	`every_ms` integer,
	PRIMARY KEY(`agent_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `agent_timers_next` ON `agent_timers` (`next_at`);--> statement-breakpoint
CREATE TABLE `agents` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`organization_id` text,
	`kind` text NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`instructions` text NOT NULL,
	`model` text,
	`tool_mode` text NOT NULL,
	`stopped` integer NOT NULL,
	`webhook_token` text,
	`promoted_to` text,
	`created_at` integer NOT NULL,
	`memory` text NOT NULL,
	`queue_seq` integer NOT NULL,
	`claim_holder` text,
	`claim_until` integer,
	`stop_requested` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `agents_owner_kind` ON `agents` (`owner`,`kind`);--> statement-breakpoint
CREATE INDEX `agents_parent` ON `agents` (`parent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `agents_webhook_token` ON `agents` (`webhook_token`);