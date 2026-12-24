CREATE TABLE `meetings` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text,
	`thread_id` text,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`starts_at` integer NOT NULL,
	`speaks` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`problem` text DEFAULT '' NOT NULL,
	`transcript` text DEFAULT '[]' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `schedule_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`schedule_id` text NOT NULL,
	`at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`message_id` integer,
	`outcome` text NOT NULL,
	FOREIGN KEY (`schedule_id`) REFERENCES `schedules`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `schedule_runs_schedule` ON `schedule_runs` (`schedule_id`,`id`);--> statement-breakpoint
CREATE TABLE `schedules` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`thread_id` text,
	`title` text NOT NULL,
	`task` text NOT NULL,
	`rule` text NOT NULL,
	`zone` text NOT NULL,
	`next_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `telegram_bots` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text,
	`username` text NOT NULL,
	`offset` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`bot_id`) REFERENCES `bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `telegram_chats` (
	`telegram_bot_id` text NOT NULL,
	`chat_id` integer NOT NULL,
	`thread_id` text,
	PRIMARY KEY(`telegram_bot_id`, `chat_id`),
	FOREIGN KEY (`telegram_bot_id`) REFERENCES `telegram_bots`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `threads`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `telegram_sent` (
	`telegram_bot_id` text NOT NULL,
	`chat_id` integer NOT NULL,
	`item` text NOT NULL,
	`sent_id` integer,
	PRIMARY KEY(`telegram_bot_id`, `chat_id`, `item`),
	FOREIGN KEY (`telegram_bot_id`) REFERENCES `telegram_bots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `telegram_users` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`name` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bots` ADD `voice` text DEFAULT '{"kind":"system","name":""}' NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `via` text DEFAULT 'app' NOT NULL;