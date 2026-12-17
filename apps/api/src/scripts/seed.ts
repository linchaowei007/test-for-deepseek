import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { InventoryService } from '../inventory/inventory.service';
import type { PrismaService } from '../prisma/prisma.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const inventoryService = new InventoryService(prisma as unknown as PrismaService);

const sampleProducts = [
  {
    name: '农夫山泉 550ml',
    description: '天然饮用水',
    sku: { name: '550ml/瓶', priceCents: 200, stock: 100 },
  },
  {
    name: '本地草莓',
    description: '当日采摘',
    sku: { name: '盒装 250g', priceCents: 1990, stock: 20 },
  },
];

async function main(): Promise<void> {
  const existingStore = await prisma.store.findFirst({
    where: { name: '本地超市演示店', deletedAt: null },
  });
  const store =
    existingStore ??
    (await prisma.store.create({
      data: {
        name: '本地超市演示店',
        address: '演示路 1 号',
        latitude: 39.9087,
        longitude: 116.3975,
        deliveryRadiusKm: 3,
        isOpen: true,
      },
    }));
  console.log(`store: ${store.id} (${store.name})`);

  const productCount = await prisma.product.count({ where: { deletedAt: null } });
  if (productCount > 0) {
    console.log('products already exist, skip sample products');
    return;
  }

  for (const sample of sampleProducts) {
    await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: { name: sample.name, description: sample.description },
      });
      const sku = await tx.sku.create({
        data: {
          productId: product.id,
          name: sample.sku.name,
          priceCents: sample.sku.priceCents,
        },
      });
      await inventoryService.setStock(tx, store.id, sku.id, sample.sku.stock);
      console.log(`product: ${product.id} sku: ${sku.id} ${product.name} ${sku.name}`);
    });
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
