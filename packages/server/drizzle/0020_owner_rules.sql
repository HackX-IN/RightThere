CREATE TABLE `audit_words` (
	`audit_id` integer PRIMARY KEY NOT NULL,
	`message_id` integer NOT NULL,
	`text` text NOT NULL,
	FOREIGN KEY (`audit_id`) REFERENCES `audit_log`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `audit_words_message` ON `audit_words` (`message_id`);--> statement-breakpoint
CREATE TABLE `owner_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text,
	`text` text NOT NULL,
	`rule` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `owner_rules_bot` ON `owner_rules` (`bot_id`);