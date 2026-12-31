ALTER TABLE `audit_log` ADD `approval_id` text REFERENCES approvals(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `audit_log` ADD `hash` text;--> statement-breakpoint
CREATE INDEX `audit_log_approval` ON `audit_log` (`approval_id`);