-- AlterTable
ALTER TABLE `orders` ADD COLUMN `coupon_discount_cents` INTEGER NULL,
    ADD COLUMN `coupon_threshold_cents` INTEGER NULL,
    ADD COLUMN `coupon_title` VARCHAR(191) NULL,
    ADD COLUMN `customer_coupon_id` VARCHAR(191) NULL,
    ADD COLUMN `discount_cents` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `coupons` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `threshold_cents` INTEGER NOT NULL,
    `discount_cents` INTEGER NOT NULL,
    `total_quantity` INTEGER NOT NULL,
    `claimed_count` INTEGER NOT NULL DEFAULT 0,
    `valid_from` DATETIME(3) NOT NULL,
    `valid_until` DATETIME(3) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,

    INDEX `coupons_status_valid_from_valid_until_idx`(`status`, `valid_from`, `valid_until`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customer_coupons` (
    `id` VARCHAR(191) NOT NULL,
    `coupon_id` VARCHAR(191) NOT NULL,
    `customer_id` VARCHAR(191) NOT NULL,
    `status` ENUM('AVAILABLE', 'LOCKED', 'USED') NOT NULL DEFAULT 'AVAILABLE',
    `locked_order_id` VARCHAR(191) NULL,
    `locked_at` DATETIME(3) NULL,
    `used_order_id` VARCHAR(191) NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `customer_coupons_locked_order_id_key`(`locked_order_id`),
    UNIQUE INDEX `customer_coupons_used_order_id_key`(`used_order_id`),
    INDEX `customer_coupons_customer_id_status_idx`(`customer_id`, `status`),
    UNIQUE INDEX `customer_coupons_coupon_id_customer_id_key`(`coupon_id`, `customer_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `orders_customer_coupon_id_idx` ON `orders`(`customer_coupon_id`);

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_customer_coupon_id_fkey` FOREIGN KEY (`customer_coupon_id`) REFERENCES `customer_coupons`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_coupons` ADD CONSTRAINT `customer_coupons_coupon_id_fkey` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_coupons` ADD CONSTRAINT `customer_coupons_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
