-- AlterTable
ALTER TABLE `orders` ADD COLUMN `pay_expire_at` DATETIME(3) NULL;

-- Backfill existing orders with the default 15-minute payment window
UPDATE `orders`
SET `pay_expire_at` = DATE_ADD(`created_at`, INTERVAL 15 MINUTE)
WHERE `pay_expire_at` IS NULL;

ALTER TABLE `orders` MODIFY COLUMN `pay_expire_at` DATETIME(3) NOT NULL;

-- CreateIndex
CREATE INDEX `orders_status_pay_expire_at_idx` ON `orders`(`status`, `pay_expire_at`);
