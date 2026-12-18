import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import type { AdminPrincipal } from '../auth/auth.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { InventoryService } from '../inventory/inventory.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { AdminCatalogController } from './admin-catalog.controller';
import { CatalogService } from './catalog.service';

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

function mockContext(handler: (...args: never[]) => unknown, admin?: AdminPrincipal): ExecutionContext {
  const request: { admin?: AdminPrincipal } = {};
  if (admin) {
    request.admin = admin;
  }
  return {
    getHandler: () => handler,
    getClass: () => AdminCatalogController,
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

const prisma = new PrismaClient();
const prismaService = prisma as unknown as PrismaService;
const inventoryService = new InventoryService(prismaService);
const couponService = new CouponService(prismaService);

let uploadDir = '';
let storageService: StorageService;
let catalogService: CatalogService;
let ordersService: OrdersService;

let storeId = '';
let customerId = '';
let productId = '';
const orderIds: string[] = [];

const orderAddress = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

beforeAll(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'supermarket-catalog-images-'));
  storageService = new StorageService(new LocalStorageDriver(uploadDir));
  catalogService = new CatalogService(prismaService, inventoryService, storageService);
  const pricingService = new PricingService(prismaService, couponService, storageService);
  ordersService = new OrdersService(prismaService, pricingService, inventoryService, couponService);

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `图片测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;
  const customer = await prisma.customer.create({
    data: { nickname: `图片测试用户-${suffix}` },
  });
  customerId = customer.id;
});

afterAll(async () => {
  if (orderIds.length > 0) {
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (customerId) {
    await prisma.customer.deleteMany({ where: { id: customerId } });
  }
  if (storeId) {
    await prisma.inventory.deleteMany({ where: { storeId } });
  }
  if (productId) {
    const skus = await prisma.sku.findMany({ where: { productId }, select: { id: true } });
    const skuIds = skus.map((sku) => sku.id);
    if (skuIds.length > 0) {
      await prisma.inventory.deleteMany({ where: { skuId: { in: skuIds } } });
      await prisma.sku.deleteMany({ where: { id: { in: skuIds } } });
    }
    await prisma.productImage.deleteMany({ where: { productId } });
    await prisma.product.delete({ where: { id: productId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  await prisma.$disconnect();
  if (uploadDir) {
    await rm(uploadDir, { recursive: true, force: true });
  }
});

describe('product image upload permissions', () => {
  const guard = new AdminRolesGuard(new Reflector());
  const admin: AdminPrincipal = { id: 'admin-1', username: 'admin', role: 'ADMIN' };
  const staff: AdminPrincipal = { id: 'staff-1', username: 'staff', role: 'STAFF' };

  it('allows ADMIN to call the upload endpoint', () => {
    expect(
      guard.canActivate(mockContext(AdminCatalogController.prototype.uploadImage, admin)),
    ).toBe(true);
  });

  it('rejects STAFF on the upload endpoint with 403 FORBIDDEN', () => {
    expect(() =>
      guard.canActivate(mockContext(AdminCatalogController.prototype.uploadImage, staff)),
    ).toThrowError(expect.objectContaining({ code: 'FORBIDDEN', httpStatus: 403 }));
  });
});

describe('product images (integration)', () => {
  it('uploads images, attaches ordered images to a product and exposes them in admin/storefront', async () => {
    const first = await catalogService.uploadImage(pngBuffer('first').toString('base64'));
    const second = await catalogService.uploadImage(pngBuffer('second').toString('base64'));
    expect(first.objectKey).toMatch(/^products\/[0-9a-f-]+\.png$/);
    expect(first.contentType).toBe('image/png');
    expect(first.url).toBe(`/api/v1/uploads/${first.objectKey}`);
    expect(await storageService.exists(first.objectKey)).toBe(true);

    const created = await catalogService.createProduct({
      storeId,
      name: '带图商品',
      description: '图片测试',
      imageObjectKeys: [second.objectKey, first.objectKey],
      skus: [{ name: '标准规格', priceCents: 500, stock: 10 }],
    });
    productId = created.id;
    expect(created.images.map((image) => image.objectKey)).toEqual([
      second.objectKey,
      first.objectKey,
    ]);
    expect(created.images.map((image) => image.sortOrder)).toEqual([0, 1]);
    expect(created.images[0]?.url).toBe(second.url);

    const adminProducts = await catalogService.listAdminProducts(storeId);
    const listed = adminProducts.find((product) => product.id === productId);
    expect(listed?.images.map((image) => image.url)).toEqual([second.url, first.url]);

    const storefront = await catalogService.listStorefrontProducts(storeId);
    const storefrontProduct = storefront.products.find((product) => product.id === productId);
    expect(storefrontProduct?.images.map((image) => image.url)).toEqual([second.url, first.url]);
  });

  it('rejects unknown or unsafe image object keys', async () => {
    await expect(
      catalogService.createProduct({
        storeId,
        name: '非法图片商品',
        imageObjectKeys: ['products/does-not-exist.png'],
        skus: [{ name: '规格', priceCents: 100, stock: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    await expect(
      catalogService.updateProduct(productId, { imageObjectKeys: ['../secret.png'] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('reorders and removes product images while keeping snapshots for historical orders', async () => {
    const first = await catalogService.uploadImage(pngBuffer('order-cover-one').toString('base64'));
    const second = await catalogService.uploadImage(pngBuffer('order-cover-two').toString('base64'));

    const updated = await catalogService.updateProduct(productId, {
      imageObjectKeys: [first.objectKey],
    });
    expect(updated.images.map((image) => image.objectKey)).toEqual([first.objectKey]);

    const skuId = await firstSkuId(productId);
    const createdOrder = await ordersService.createOrder(
      customerId,
      `image-snapshot-${Date.now()}-a`,
      {
        storeId,
        items: [{ skuId, quantity: 1 }],
        address: orderAddress,
      },
    );
    orderIds.push(createdOrder.id);
    expect(createdOrder.items[0]?.productImageUrl).toBe(first.url);

    const quote = await new PricingService(prismaService, couponService, storageService).quote(
      storeId,
      [{ skuId, quantity: 1 }],
    );
    expect(quote.lines[0]?.productImageUrl).toBe(first.url);

    await catalogService.updateProduct(productId, { imageObjectKeys: [second.objectKey] });
    const reordered = await catalogService.listAdminProducts(storeId);
    expect(reordered.find((product) => product.id === productId)?.images[0]?.url).toBe(second.url);

    const oldOrder = await ordersService.getOrder(customerId, createdOrder.id);
    expect(oldOrder.items[0]?.productImageUrl).toBe(first.url);
    expect(await storageService.exists(first.objectKey)).toBe(true);

    const secondOrder = await ordersService.createOrder(
      customerId,
      `image-snapshot-${Date.now()}-b`,
      {
        storeId,
        items: [{ skuId, quantity: 1 }],
        address: orderAddress,
      },
    );
    orderIds.push(secondOrder.id);
    expect(secondOrder.items[0]?.productImageUrl).toBe(second.url);

    await catalogService.updateProduct(productId, { imageObjectKeys: [] });
    const afterDelete = await ordersService.getOrder(customerId, createdOrder.id);
    expect(afterDelete.items[0]?.productImageUrl).toBe(first.url);
    expect(await storageService.exists(first.objectKey)).toBe(true);
    expect(await storageService.exists(second.objectKey)).toBe(true);

    const unreferenced = await catalogService.uploadImage(pngBuffer('unused').toString('base64'));
    await catalogService.updateProduct(productId, { imageObjectKeys: [unreferenced.objectKey] });
    await catalogService.updateProduct(productId, { imageObjectKeys: [] });
    expect(await storageService.exists(unreferenced.objectKey)).toBe(false);
  });
});

async function firstSkuId(id: string): Promise<string> {
  const sku = await prisma.sku.findFirstOrThrow({
    where: { productId: id, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  return sku.id;
}
