-- CreateTable
CREATE TABLE `wechat_subscribe_messages` (
    `id` VARCHAR(191) NOT NULL,
    `order_id` VARCHAR(191) NOT NULL,
    `customer_id` VARCHAR(191) NOT NULL,
    `template` ENUM('PAYMENT_SUCCESS', 'DELIVERY_SHIPPED', 'ORDER_AUTO_COMPLETED', 'REFUND_COMPLETED') NOT NULL,
    `template_id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `content` TEXT NOT NULL,
    `page` VARCHAR(191) NULL,
    `data` JSON NOT NULL,
    `status` ENUM('PENDING', 'SENT', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `provider` VARCHAR(191) NOT NULL,
    `provider_message_id` VARCHAR(191) NULL,
    `openid` VARCHAR(191) NULL,
    `error_message` TEXT NULL,
    `idempotency_key` VARCHAR(191) NOT NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `wechat_subscribe_messages_idempotency_key_key`(`idempotency_key`),
    INDEX `wechat_subscribe_messages_order_id_created_at_idx`(`order_id`, `created_at`),
    INDEX `wechat_subscribe_messages_customer_id_created_at_idx`(`customer_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `wechat_subscribe_messages` ADD CONSTRAINT `wechat_subscribe_messages_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `wechat_subscribe_messages` ADD CONSTRAINT `wechat_subscribe_messages_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
