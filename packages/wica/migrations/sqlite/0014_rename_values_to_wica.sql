-- ADR 0025: the stored values that said hub say wica. The right that covers every other right of a person:
UPDATE api_keys SET rights = trim(replace(' ' || rights || ' ', ' hub ', ' wica ')) WHERE ' ' || rights || ' ' LIKE '% hub %';--> statement-breakpoint
UPDATE oauth_authorizations SET rights = trim(replace(' ' || rights || ' ', ' hub ', ' wica ')) WHERE ' ' || rights || ' ' LIKE '% hub %';--> statement-breakpoint
UPDATE oauth_tokens SET rights = trim(replace(' ' || rights || ' ', ' hub ', ' wica ')) WHERE ' ' || rights || ' ' LIKE '% hub %';--> statement-breakpoint
-- The wake-ups Wica itself queued, and the single health probe row:
UPDATE agent_queue SET wake = replace(wake, '"source":{"kind":"hub"}', '"source":{"kind":"wica"}') WHERE wake LIKE '%"source":{"kind":"hub"}%';--> statement-breakpoint
UPDATE health_probes SET id = 'wica' WHERE id = 'hub';
