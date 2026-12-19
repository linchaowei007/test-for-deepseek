-- CreateTable
CREATE TABLE `refund_evidence_images` (
    `id` VARCHAR(191) NOT NULL,
    `refund_order_id` VARCHAR(191) NOT NULL,
    `object_key` VARCHAR(191) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `refund_evidence_images_refund_order_id_object_key_key`(`refund_order_id`, `object_key`),
    INDEX `refund_evidence_images_refund_order_id_sort_order_idx`(`refund_order_id`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `refund_evidence_images` ADD CONSTRAINT `refund_evidence_images_refund_order_id_fkey` FOREIGN KEY (`refund_order_id`) REFERENCES `refund_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
