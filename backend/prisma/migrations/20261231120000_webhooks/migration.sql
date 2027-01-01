-- CreateTable
CREATE TABLE `webhook_destinos` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `url` VARCHAR(500) NOT NULL,
    `segredo_cifrado` VARCHAR(255) NOT NULL,
    `ativo` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_eventos` (
    `id` CHAR(36) NOT NULL,
    `tipo` VARCHAR(60) NOT NULL,
    `dados` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhook_entregas` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `evento_id` CHAR(36) NOT NULL,
    `destino_id` INTEGER NOT NULL,
    `status` ENUM('PENDENTE', 'ENTREGUE', 'FALHOU') NOT NULL DEFAULT 'PENDENTE',
    `tentativas` INTEGER NOT NULL DEFAULT 0,
    `proxima_tentativa_em` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `erro` VARCHAR(200) NULL,
    `entregue_em` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `webhook_entregas_destino_id_idx`(`destino_id`),
    INDEX `webhook_entregas_status_proxima_tentativa_em_idx`(`status`, `proxima_tentativa_em`),
    UNIQUE INDEX `webhook_entregas_evento_id_destino_id_key`(`evento_id`, `destino_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `webhook_entregas` ADD CONSTRAINT `webhook_entregas_evento_id_fkey` FOREIGN KEY (`evento_id`) REFERENCES `webhook_eventos`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `webhook_entregas` ADD CONSTRAINT `webhook_entregas_destino_id_fkey` FOREIGN KEY (`destino_id`) REFERENCES `webhook_destinos`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

