-- AlterTable
ALTER TABLE `orders`
    ADD COLUMN `picking_slip_printed_at` DATETIME(3) NULL,
    ADD COLUMN `picking_slip_reprint_count` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `delivery_provider` VARCHAR(191) NULL,
    ADD COLUMN `delivery_order_id` VARCHAR(191) NULL,
    ADD COLUMN `waybill_no` VARCHAR(191) NULL,
    ADD COLUMN `courier_name` VARCHAR(191) NULL,
    ADD COLUMN `courier_phone` VARCHAR(191) NULL,
    ADD COLUMN `delivery_requested_at` DATETIME(3) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `orders_waybill_no_key` ON `orders`(`waybill_no`);
