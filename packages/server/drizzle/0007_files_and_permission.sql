CREATE TABLE `message_files` (
	`id` text PRIMARY KEY NOT NULL,
	`message_id` integer NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`size` integer NOT NULL,
	`data` blob NOT NULL,
	FOREIGN KEY (`message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `message_files_message` ON `message_files` (`message_id`,`position`);--> statement-breakpoint
ALTER TABLE `bots` ADD `permission` text DEFAULT 'auto' NOT NULL;