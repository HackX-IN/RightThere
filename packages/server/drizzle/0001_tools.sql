CREATE TABLE `approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`message_id` integer NOT NULL,
	`thread_id` text NOT NULL,
	`bot_id` text,
	`source_id` text,
	`source` text NOT NULL,
	`tool` text NOT NULL,
	`fingerprint` text NOT NULL,
	`input` text NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`result` text DEFAULT '' NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_id`) REFERENCES `tool_sources`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `approvals_message` ON `approvals` (`message_id`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`bot` text NOT NULL,
	`source` text NOT NULL,
	`tool` text NOT NULL,
	`decision` text NOT NULL,
	`by` text NOT NULL,
	`result` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_at` ON `audit_log` (`at`);--> statement-breakpoint
CREATE TABLE `bot_tool_sources` (
	`bot_id` text NOT NULL,
	`source_id` text NOT NULL,
	PRIMARY KEY(`bot_id`, `source_id`),
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `tool_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `tool_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`target` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tool_sources_name_unique` ON `tool_sources` (`name`);--> statement-breakpoint
CREATE TABLE `tools` (
	`source_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`input_schema` text NOT NULL,
	`changes` integer NOT NULL,
	`fingerprint` text NOT NULL,
	`rule` text DEFAULT 'ask' NOT NULL,
	PRIMARY KEY(`source_id`, `name`),
	FOREIGN KEY (`source_id`) REFERENCES `tool_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
