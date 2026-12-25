-- AlterTable
ALTER TABLE `wechat_subscribe_messages`
    ADD COLUMN `attempts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `last_attempt_at` DATETIME(3) NULL,
    ADD COLUMN `next_attempt_at` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `wechat_subscribe_messages_status_attempts_next_attempt_at_idx` ON `wechat_subscribe_messages`(`status`, `attempts`, `next_attempt_at`);
