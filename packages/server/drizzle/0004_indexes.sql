CREATE INDEX `approvals_status` ON `approvals` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `approvals_thread` ON `approvals` (`thread_id`);--> statement-breakpoint
CREATE INDEX `artifacts_message` ON `artifacts` (`message_id`);--> statement-breakpoint
CREATE INDEX `messages_status` ON `messages` (`status`,`id`);--> statement-breakpoint
CREATE INDEX `messages_created` ON `messages` (`created_at`);--> statement-breakpoint
CREATE INDEX `schedule_runs_message` ON `schedule_runs` (`message_id`);