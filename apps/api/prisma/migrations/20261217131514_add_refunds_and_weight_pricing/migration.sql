-- AlterTable
ALTER TABLE `order_items` ADD COLUMN `actual_subtotal_cents` INTEGER NULL,
    ADD COLUMN `actual_weight_grams` INTEGER NULL,
    ADD COLUMN `estimated_weight_grams` INTEGER NULL,
    ADD COLUMN `pricing_mode` ENUM('PIECE', 'WEIGHT') NOT NULL DEFAULT 'PIECE',
    ADD COLUMN `weight_recorded_at` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `skus` ADD COLUMN `pricing_mode` ENUM('PIECE', 'WEIGHT') NOT NULL DEFAULT 'PIECE';

-- CreateTable
CREATE TABLE `refund_orders` (
    `id` VARCHAR(191) NOT NULL,
    `refund_no` VARCHAR(191) NOT NULL,
    `order_id` VARCHAR(191) NOT NULL,
    `order_item_id` VARCHAR(191) NULL,
    `customer_id` VARCHAR(191) NOT NULL,
    `type` ENUM('CUSTOMER_CANCEL', 'AFTER_SALE', 'WEIGHT_DIFFERENCE', 'LATE_PAYMENT') NOT NULL,
    `status` ENUM('PENDING', 'SUCCESS', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `amount_cents` INTEGER NOT NULL,
    `reason` TEXT NULL,
    `from_status` ENUM('PENDING_PAYMENT', 'PAID', 'PICKING', 'DELIVERING', 'COMPLETED', 'CANCELLED', 'REFUNDING', 'REFUNDED') NOT NULL,
    `provider_refund_no` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `processed_at` DATETIME(3) NULL,

    UNIQUE INDEX `refund_orders_refund_no_key`(`refund_no`),
    UNIQUE INDEX `refund_orders_provider_refund_no_key`(`provider_refund_no`),
    INDEX `refund_orders_order_id_idx`(`order_id`),
    INDEX `refund_orders_customer_id_created_at_idx`(`customer_id`, `created_at`),
    INDEX `refund_orders_status_created_at_idx`(`status`, `created_at`),
    UNIQUE INDEX `refund_orders_order_item_id_type_key`(`order_item_id`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `supplement_charges` (
    `id` VARCHAR(191) NOT NULL,
    `charge_no` VARCHAR(191) NOT NULL,
    `order_id` VARCHAR(191) NOT NULL,
    `order_item_id` VARCHAR(191) NOT NULL,
    `customer_id` VARCHAR(191) NOT NULL,
    `amount_cents` INTEGER NOT NULL,
    `status` ENUM('PENDING_PAYMENT', 'PAID') NOT NULL DEFAULT 'PENDING_PAYMENT',
    `provider_transaction_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `paid_at` DATETIME(3) NULL,

    UNIQUE INDEX `supplement_charges_charge_no_key`(`charge_no`),
    UNIQUE INDEX `supplement_charges_order_item_id_key`(`order_item_id`),
    UNIQUE INDEX `supplement_charges_provider_transaction_id_key`(`provider_transaction_id`),
    INDEX `supplement_charges_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `refund_orders` ADD CONSTRAINT `refund_orders_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_orders` ADD CONSTRAINT `refund_orders_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refund_orders` ADD CONSTRAINT `refund_orders_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplement_charges` ADD CONSTRAINT `supplement_charges_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplement_charges` ADD CONSTRAINT `supplement_charges_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `supplement_charges` ADD CONSTRAINT `supplement_charges_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
