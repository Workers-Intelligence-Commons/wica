ALTER TABLE `agent_checks` ADD `asked_by` text REFERENCES people(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `agent_checks_asked` ON `agent_checks` (`asked_by`);--> statement-breakpoint
ALTER TABLE `agent_timers` ADD `asked_by` text REFERENCES people(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `agent_timers_asked` ON `agent_timers` (`asked_by`);