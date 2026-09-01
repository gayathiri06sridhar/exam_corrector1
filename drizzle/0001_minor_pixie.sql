CREATE TABLE `evaluationRuns` (
	`id` varchar(64) NOT NULL,
	`workflowId` varchar(64) NOT NULL,
	`usedLlm` boolean NOT NULL DEFAULT false,
	`outcome` enum('completed','fallback') NOT NULL,
	`completedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `evaluationRuns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `examFiles` (
	`id` varchar(64) NOT NULL,
	`workflowId` varchar(64) NOT NULL,
	`studentId` varchar(64),
	`kind` enum('question_paper','answer_sheet') NOT NULL,
	`storageKey` varchar(512) NOT NULL,
	`storageUrl` varchar(768) NOT NULL,
	`originalName` varchar(255) NOT NULL,
	`mimeType` varchar(120) NOT NULL,
	`byteSize` bigint NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `examFiles_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `examStudents` (
	`id` varchar(64) NOT NULL,
	`workflowId` varchar(64) NOT NULL,
	`name` varchar(180) NOT NULL,
	`rollNumber` varchar(96) NOT NULL,
	`status` enum('draft','ready','evaluating','completed') NOT NULL DEFAULT 'draft',
	`extractedAnswerContent` text,
	`score` int,
	`feedbackJson` text,
	`evaluationMode` enum('deterministic','llm','fallback'),
	`evaluatedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `examStudents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `examWorkflows` (
	`id` varchar(64) NOT NULL,
	`teacherName` varchar(160) NOT NULL,
	`teacherEmail` varchar(320) NOT NULL,
	`subject` varchar(240) NOT NULL DEFAULT '',
	`markingCriteria` text,
	`strictness` enum('easy','medium','strict') NOT NULL DEFAULT 'medium',
	`status` enum('draft','ready','evaluating','completed') NOT NULL DEFAULT 'draft',
	`questionPaperFileId` varchar(64),
	`questionPaperName` varchar(255),
	`evaluatedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `examWorkflows_id` PRIMARY KEY(`id`)
);
