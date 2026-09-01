ALTER TABLE `examWorkflows` MODIFY COLUMN `strictness` enum('easy','medium','strict','normal','partial_credit') NOT NULL DEFAULT 'normal';
UPDATE `examWorkflows` SET `strictness` = CASE
  WHEN `strictness` = 'easy' THEN 'partial_credit'
  WHEN `strictness` = 'medium' THEN 'normal'
  ELSE `strictness`
END;
ALTER TABLE `examWorkflows` MODIFY COLUMN `strictness` enum('strict','normal','partial_credit') NOT NULL DEFAULT 'normal';
