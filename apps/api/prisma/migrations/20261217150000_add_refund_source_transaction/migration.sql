-- AlterTable
ALTER TABLE `refund_orders` ADD COLUMN `source_transaction_id` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `refund_orders_source_transaction_id_key` ON `refund_orders`(`source_transaction_id`);
