import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from './inventory.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const inventoryService = new InventoryService(prisma as unknown as PrismaService);

let storeId = '';
let productId = '';
let skuId = '';

beforeAll(async () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `库存测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const product = await prisma.product.create({
    data: { name: `库存测试商品-${suffix}` },
  });
  productId = product.id;

  const sku = await prisma.sku.create({
    data: { productId, name: '标准规格', priceCents: 100 },
  });
  skuId = sku.id;

  await prisma.inventory.create({
    data: { storeId, skuId, stock: 5, reserved: 0 },
  });
});

afterAll(async () => {
  if (storeId && skuId) {
    await prisma.inventory.deleteMany({ where: { storeId } });
  }
  if (skuId) {
    await prisma.sku.deleteMany({ where: { id: skuId } });
  }
  if (productId) {
    await prisma.product.deleteMany({ where: { id: productId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  await prisma.$disconnect();
});

describe('InventoryService (integration)', () => {
  it('prevents overselling under concurrent reservations', async () => {
    const attempts = Array.from({ length: 10 }, () =>
      prisma.$transaction((tx) =>
        inventoryService.reserve(tx, storeId, [{ skuId, quantity: 1 }]),
      ),
    );

    const results = await Promise.allSettled(attempts);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(5);
    expect(rejected).toHaveLength(5);
    for (const result of rejected) {
      expect(result.reason).toBeInstanceOf(AppError);
      expect((result.reason as AppError).code).toBe('INSUFFICIENT_STOCK');
    }

    const inventory = await prisma.inventory.findUnique({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(inventory?.stock).toBe(0);
    expect(inventory?.reserved).toBe(5);

    await prisma.$transaction((tx) =>
      inventoryService.release(tx, storeId, [{ skuId, quantity: 2 }]),
    );
    const afterRelease = await prisma.inventory.findUnique({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(afterRelease?.stock).toBe(2);
    expect(afterRelease?.reserved).toBe(3);
  });

  it('rejects setting available stock below reserved stock', async () => {
    await expect(
      inventoryService.updateStock(storeId, skuId, 1),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const inventory = await prisma.inventory.findUnique({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(inventory?.stock).toBe(2);
    expect(inventory?.reserved).toBe(3);
  });
});
