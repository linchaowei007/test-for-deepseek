import { existsSync } from 'node:fs';
import { mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorageDriver } from './local-storage.driver';
import { cleanupOrphanUploads } from './local-orphan-cleanup';
import { migrateLocalUploadsToDriver } from './storage-migration';
import type { StorageDriver, StoredObjectData } from './storage.types';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

function pngBuffer(label: string): Buffer {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(label),
  ]);
}

class MemoryStorageDriver implements StorageDriver {
  readonly objects = new Map<string, StoredObjectData>();
  putCalls = 0;

  async put(objectKey: string, data: Buffer, contentType: string): Promise<void> {
    this.putCalls += 1;
    this.objects.set(objectKey, { data: Buffer.from(data), contentType });
  }

  async get(objectKey: string): Promise<StoredObjectData | null> {
    return this.objects.get(objectKey) ?? null;
  }

  async exists(objectKey: string): Promise<boolean> {
    return this.objects.has(objectKey);
  }

  async delete(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  getPublicUrl(objectKey: string): string {
    return `https://cos.example.com/${objectKey}`;
  }
}

const prisma = new PrismaClient();
const tempDirs: string[] = [];
const orderIds: string[] = [];
const refundOrderIds: string[] = [];
let storeId = '';
let customerId = '';
let productId = '';
let skuId = '';

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function createOrderWithSnapshots(
  snapshotUrls: [string | null, string | null, string | null],
): Promise<string> {
  const suffix = uniqueSuffix();
  const order = await prisma.order.create({
    data: {
      orderNo: `MAINT-${suffix}`,
      customerId,
      storeId,
      totalCents: 300,
      discountCents: 0,
      receiverName: '张三',
      receiverPhone: '13800138000',
      addressDetail: '维护测试地址',
      latitude: 39.9097,
      longitude: 116.3975,
      idempotencyKey: `maint-${suffix}`,
      payExpireAt: new Date(Date.now() + 60 * 60 * 1000),
      items: {
        create: snapshotUrls.map((productImageUrl) => ({
          skuId,
          productName: '维护测试商品',
          skuName: '默认规格',
          productImageUrl,
          unitPriceCents: 100,
          quantity: 1,
          subtotalCents: 100,
        })),
      },
    },
  });
  orderIds.push(order.id);
  return order.id;
}

beforeAll(async () => {
  const suffix = uniqueSuffix();
  const store = await prisma.store.create({
    data: {
      name: `存储维护测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;
  const customer = await prisma.customer.create({
    data: { nickname: `存储维护测试用户-${suffix}` },
  });
  customerId = customer.id;
  const product = await prisma.product.create({
    data: {
      name: `存储维护测试商品-${suffix}`,
      skus: {
        create: [{ name: '默认规格', priceCents: 100 }],
      },
    },
    include: { skus: true },
  });
  productId = product.id;
  skuId = product.skus[0]!.id;
});

afterAll(async () => {
  if (refundOrderIds.length > 0) {
    await prisma.refundEvidenceImage.deleteMany({
      where: { refundOrderId: { in: refundOrderIds } },
    });
    await prisma.refundOrder.deleteMany({ where: { id: { in: refundOrderIds } } });
  }
  if (orderIds.length > 0) {
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (productId) {
    await prisma.productImage.deleteMany({ where: { productId } });
    await prisma.sku.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
  }
  if (customerId) {
    await prisma.customer.deleteMany({ where: { id: customerId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  await prisma.$disconnect();
  for (const dir of tempDirs) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe('migrateLocalUploadsToDriver', () => {
  it('uploads local objects, backfills local order snapshots and stays idempotent', async () => {
    const suffix = uniqueSuffix();
    const sourceDir = await createTempDir('supermarket-storage-migrate-');
    const sourceDriver = new LocalStorageDriver(sourceDir);
    const keyA = `products/${suffix}-a.png`;
    const keyExisting = `products/${suffix}-existing.png`;
    const keyMissing = `products/${suffix}-missing.png`;
    const keyAcos = `products/${suffix}-already-cos.png`;
    const dataA = pngBuffer(`migrate-a-${suffix}`);
    const dataExisting = pngBuffer(`migrate-existing-${suffix}`);
    await sourceDriver.put(keyA, dataA, 'image/png');
    await sourceDriver.put(keyExisting, dataExisting, 'image/png');
    const localUrlA = sourceDriver.getPublicUrl(keyA);
    const localUrlExisting = sourceDriver.getPublicUrl(keyExisting);
    const localUrlMissing = sourceDriver.getPublicUrl(keyMissing);
    const cosUrlAlready = `https://cos.example.com/${keyAcos}`;

    await prisma.productImage.createMany({
      data: [
        { productId, objectKey: keyA, sortOrder: 0 },
        { productId, objectKey: keyExisting, sortOrder: 1 },
      ],
    });
    const orderId = await createOrderWithSnapshots([
      localUrlA,
      localUrlMissing,
      cosUrlAlready,
    ]);
    await prisma.orderItem.create({
      data: {
        orderId,
        skuId,
        productName: '维护测试商品',
        skuName: '已有 COS 快照',
        productImageUrl: localUrlExisting,
        unitPriceCents: 100,
        quantity: 1,
        subtotalCents: 100,
      },
    });

    const targetDriver = new MemoryStorageDriver();
    targetDriver.objects.set(keyExisting, {
      data: Buffer.from(dataExisting),
      contentType: 'image/png',
    });

    const dryRun = await migrateLocalUploadsToDriver({
      prisma,
      sourceDir,
      targetDriver,
      dryRun: true,
    });
    expect(dryRun).toMatchObject({
      dryRun: true,
      scannedLocalFiles: 2,
      uploaded: 1,
      skippedExisting: 1,
      updatedOrderItems: 2,
    });
    expect(dryRun.missingObjects).toContain(keyMissing);
    expect(dryRun.missingObjects).not.toContain(keyA);
    expect(dryRun.skippedOrderItems).toBeGreaterThanOrEqual(1);
    expect(targetDriver.putCalls).toBe(0);
    let items = await prisma.orderItem.findMany({ where: { orderId } });
    expect(items.find((item) => item.productImageUrl === localUrlA)).toBeDefined();
    expect(items.find((item) => item.productImageUrl === localUrlExisting)).toBeDefined();

    const migrated = await migrateLocalUploadsToDriver({
      prisma,
      sourceDir,
      targetDriver,
    });
    expect(migrated).toMatchObject({
      dryRun: false,
      scannedLocalFiles: 2,
      uploaded: 1,
      skippedExisting: 1,
      updatedOrderItems: 2,
    });
    expect(migrated.missingObjects).toContain(keyMissing);
    expect(migrated.missingObjects).not.toContain(keyA);
    expect(migrated.skippedOrderItems).toBeGreaterThanOrEqual(1);
    expect(targetDriver.putCalls).toBe(1);
    expect(targetDriver.objects.get(keyA)?.data).toEqual(dataA);
    expect(targetDriver.getPublicUrl(keyA)).toBe(`https://cos.example.com/${keyA}`);
    items = await prisma.orderItem.findMany({ where: { orderId } });
    const urls = items.map((item) => item.productImageUrl);
    expect(urls).toContain(`https://cos.example.com/${keyA}`);
    expect(urls).toContain(`https://cos.example.com/${keyExisting}`);
    expect(urls).toContain(localUrlMissing);
    expect(urls).toContain(cosUrlAlready);
    expect(urls).not.toContain(localUrlA);
    expect(urls).not.toContain(localUrlExisting);
    const productImages = await prisma.productImage.findMany({
      where: { productId, objectKey: { in: [keyA, keyExisting] } },
    });
    expect(productImages).toHaveLength(2);

    const second = await migrateLocalUploadsToDriver({
      prisma,
      sourceDir,
      targetDriver,
    });
    expect(second).toMatchObject({
      uploaded: 0,
      skippedExisting: 2,
      updatedOrderItems: 0,
    });
    expect(second.missingObjects).toContain(keyMissing);
    expect(second.skippedOrderItems).toBeGreaterThanOrEqual(1);
    expect(targetDriver.putCalls).toBe(1);
  });
});

describe('cleanupOrphanUploads', () => {
  it('deletes only aged unreferenced local images and respects dry-run and references', async () => {
    const suffix = uniqueSuffix();
    const baseDir = await createTempDir('supermarket-orphan-cleanup-');
    const driver = new LocalStorageDriver(baseDir);
    const oldOrphan = `products/${suffix}-old-orphan.png`;
    const youngOrphan = `products/${suffix}-young-orphan.png`;
    const productRef = `products/${suffix}-product-ref.png`;
    const orderRef = `products/${suffix}-order-ref.png`;
    const refundRef = `refunds/${suffix}-refund-evidence.png`;
    const unsafeFile = `products/${suffix}-notes.txt`;
    for (const key of [oldOrphan, youngOrphan, productRef, orderRef, refundRef, unsafeFile]) {
      await driver.put(key, pngBuffer(key), 'image/png');
    }
    const now = new Date();
    const oldDate = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    for (const key of [oldOrphan, productRef, orderRef, refundRef, unsafeFile]) {
      const filePath = join(baseDir, ...key.split('/'));
      await utimes(filePath, oldDate, oldDate);
    }
    await prisma.productImage.create({
      data: { productId, objectKey: productRef, sortOrder: 2 },
    });
    const orderId = await createOrderWithSnapshots([driver.getPublicUrl(orderRef), null, null]);
    const refund = await prisma.refundOrder.create({
      data: {
        refundNo: `RF-MAINT-${suffix}`,
        orderId,
        customerId,
        type: 'AFTER_SALE',
        status: 'PENDING',
        amountCents: 100,
        fromStatus: 'PAID',
        evidenceImages: { create: { objectKey: refundRef, sortOrder: 0 } },
      },
    });
    refundOrderIds.push(refund.id);

    const dryRun = await cleanupOrphanUploads({
      prisma,
      baseDir,
      minAgeMs: 60 * 60 * 1000,
      now,
      dryRun: true,
    });
    expect(dryRun).toMatchObject({
      dryRun: true,
      scanned: 6,
      deleted: [oldOrphan],
      skippedReferenced: [orderRef, productRef, refundRef],
      skippedYoung: [youngOrphan],
      skippedUnsafe: [unsafeFile],
    });
    expect(await driver.exists(oldOrphan)).toBe(true);

    const cleaned = await cleanupOrphanUploads({
      prisma,
      baseDir,
      minAgeMs: 60 * 60 * 1000,
      now,
    });
    expect(cleaned).toMatchObject({
      dryRun: false,
      scanned: 6,
      deleted: [oldOrphan],
      skippedReferenced: [orderRef, productRef, refundRef],
      skippedYoung: [youngOrphan],
      skippedUnsafe: [unsafeFile],
    });
    expect(await driver.exists(oldOrphan)).toBe(false);
    expect(await driver.exists(youngOrphan)).toBe(true);
    expect(await driver.exists(productRef)).toBe(true);
    expect(await driver.exists(orderRef)).toBe(true);
    expect(await driver.exists(refundRef)).toBe(true);
    expect((await stat(join(baseDir, ...unsafeFile.split('/')))).isFile()).toBe(true);
    expect(orderId).toBeTruthy();
  });
});
