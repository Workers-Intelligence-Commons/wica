CREATE TABLE `secrets` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` text,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`nonce` text NOT NULL,
	`ciphertext` text NOT NULL,
	`wrapped_key` text NOT NULL,
	`master_key_id` text NOT NULL,
	`version` integer NOT NULL,
	`refresh_claim` text,
	`refresh_claimed_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
