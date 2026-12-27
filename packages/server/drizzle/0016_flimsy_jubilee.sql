CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`path` text NOT NULL,
	`bot_ids` text DEFAULT '[]' NOT NULL,
	`map` text DEFAULT '' NOT NULL,
	`head` text DEFAULT '' NOT NULL,
	`built_at` integer DEFAULT 0 NOT NULL,
	`problem` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
