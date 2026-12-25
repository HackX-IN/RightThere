CREATE TABLE `extra_usage` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bot_id` text,
	`bot_name` text NOT NULL,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `extra_usage_created` ON `extra_usage` (`created_at`);--> statement-breakpoint
ALTER TABLE `messages` ADD `memories` text DEFAULT '[]' NOT NULL;