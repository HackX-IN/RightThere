ALTER TABLE `trigger_runs` ADD `step` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `triggers` ADD `only` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `triggers` ADD `steps` text DEFAULT '[]' NOT NULL;