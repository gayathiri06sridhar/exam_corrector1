CREATE TABLE `evaluationFeedback` (
	`id` varchar(64) NOT NULL,
	`workflowId` varchar(64) NOT NULL,
	`studentId` varchar(64) NOT NULL,
	`kind` enum('observation','teacher_note') NOT NULL,
	`position` int NOT NULL,
	`content` varchar(360) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `evaluationFeedback_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `examWorkflows` ADD `accessKey` varchar(64) NOT NULL;--> statement-breakpoint
ALTER TABLE `examWorkflows` ADD CONSTRAINT `examWorkflows_accessKey_unique` UNIQUE(`accessKey`);