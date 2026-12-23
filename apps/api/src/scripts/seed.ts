import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { ensureDefaultAdmin } from '../auth/admin-seed';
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

const sampleCategories = [
  { name: '饮用水', sortOrder: 10 },
  { name: '新鲜水果', sortOrder: 20 },
  { name: '蔬菜', sortOrder: 30 },
  { name: '乳品', sortOrder: 40 },
  { name: '零食', sortOrder: 50 },
];

const sampleProducts = [
  {
    name: '农夫山泉 550ml',
    description: '天然饮用水',
    categoryName: '饮用水',
    sku: { name: '550ml/瓶', priceCents: 200, stock: 100 },
  },
  {
    name: '本地草莓',
    description: '当日采摘',
    categoryName: '新鲜水果',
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

  const categoryIds = new Map<string, string>();
  for (const sample of sampleCategories) {
    const existing = await prisma.category.findFirst({
      where: { name: sample.name, deletedAt: null },
      select: { id: true },
    });
    const category =
      existing ??
      (await prisma.category.create({
        data: { name: sample.name, sortOrder: sample.sortOrder, enabled: true },
      }));
    categoryIds.set(sample.name, category.id);
    console.log(
      existing
        ? `category: ${category.id} ${sample.name} already exists, skip`
        : `category: ${category.id} ${sample.name} created`,
    );
  }

  const productCount = await prisma.product.count({ where: { deletedAt: null } });
  if (productCount > 0) {
    console.log('products already exist, skip sample products');
    for (const sample of sampleProducts) {
      const categoryId = categoryIds.get(sample.categoryName);
      if (!categoryId) {
        continue;
      }
      const uncategorized = await prisma.product.findFirst({
        where: { name: sample.name, deletedAt: null, categoryId: null },
        select: { id: true },
      });
      if (uncategorized) {
        await prisma.product.update({
          where: { id: uncategorized.id },
          data: { categoryId },
        });
        console.log(`product: ${uncategorized.id} ${sample.name} assigned to ${sample.categoryName}`);
      }
    }
  } else {
    for (const sample of sampleProducts) {
      const categoryId = categoryIds.get(sample.categoryName) ?? null;
      await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            name: sample.name,
            description: sample.description,
            categoryId,
          },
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

  const couponCount = await prisma.coupon.count({ where: { deletedAt: null } });
  if (couponCount === 0) {
    const coupon = await prisma.coupon.create({
      data: {
        title: '满 30 减 5',
        thresholdCents: 3000,
        discountCents: 500,
        totalQuantity: 100,
        validFrom: new Date(Date.now() - 24 * 60 * 60 * 1000),
        validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    console.log(`coupon: ${coupon.id} ${coupon.title}`);
  } else {
    console.log('coupons already exist, skip sample coupon');
  }

  const { admin, created: adminCreated } = await ensureDefaultAdmin(prisma);
  if (admin.deletedAt) {
    console.log(`admin: ${admin.username} exists but is soft-deleted, skip`);
  } else if (adminCreated) {
    console.log(`admin: ${admin.username} (${admin.role}) created`);
  } else {
    console.log(`admin: ${admin.username} already exists, skip`);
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
