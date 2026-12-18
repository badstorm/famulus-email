CREATE TABLE `processed_emails` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uid` integer NOT NULL,
	`message_id` text,
	`sender` text NOT NULL,
	`recipient` text NOT NULL,
	`subject` text NOT NULL,
	`received_at` text,
	`processed_at` integer,
	`ai_analysis` text,
	`ai_json_data` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`error_message` text,
	`retry_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `processed_emails_uid_unique` ON `processed_emails` (`uid`);--> statement-breakpoint
CREATE INDEX `idx_emails_status` ON `processed_emails` (`status`);--> statement-breakpoint
CREATE INDEX `idx_emails_received` ON `processed_emails` (`received_at`);--> statement-breakpoint
CREATE INDEX `idx_emails_sender` ON `processed_emails` (`sender`);