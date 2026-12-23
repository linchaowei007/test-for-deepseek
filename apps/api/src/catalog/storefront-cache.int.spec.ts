import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import { CACHE_NAMESPACES, CacheService } from '../redis/cache.service';
import { RedisService } from '../redis/redis.service';
import { StoreClock } from '../stores/store-clock';
import { StoresService } from '../stores/stores.service';
import { CatalogService } from './catalog.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const prismaService = prisma as unknown as PrismaService;
const redisService = new RedisService();
const cacheService = new CacheService(redisService);
const inventoryService = new InventoryService(prismaService, cacheService);
const storageService = new StorageService(new LocalStorageDriver());
const catalogService = new CatalogService(
  prismaService,
  inventoryService,
  storageService,
  new StoreClock(),
  cacheService,
);
const storesService = new StoresService(prismaService, new StoreClock(), cacheService);

let storeId = '';
let categoryId = '';
let productId = '';
let skuId = '';
const extraProductIds: string[] = [];

beforeAll(async () => {
  await cacheService.invalidate(CACHE_NAMESPACES.stores);
  await cacheService.invalidate(CACHE_NAMESPACES.catalog);
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `缓存测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
      isOpen: true,
    },
  });
  storeId = store.id;
  const category = await catalogService.createCategory({
    name: `缓存测试分类-${suffix}`,
    sortOrder: 1,
    enabled: true,
  });
  categoryId = category.id;
  const product = await catalogService.createProduct({
    storeId,
    name: '缓存测试商品A',
    description: '初始描述',
    categoryId,
    skus: [{ name: '标准规格', priceCents: 500, stock: 5 }],
  });
  productId = product.id;
  const sku = await prisma.sku.findFirstOrThrow({ where: { productId } });
  skuId = sku.id;
});

afterAll(async () => {
  if (storeId) {
    await prisma.inventory.deleteMany({ where: { storeId } });
  }
  const allProductIds = [productId, ...extraProductIds].filter(Boolean);
  if (allProductIds.length > 0) {
    await prisma.sku.deleteMany({ where: { productId: { in: allProductIds } } });
    await prisma.productImage.deleteMany({ where: { productId: { in: allProductIds } } });
    await prisma.product.deleteMany({ where: { id: { in: allProductIds } } });
  }
  if (categoryId) {
    await prisma.category.deleteMany({ where: { id: categoryId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  await cacheService.invalidate(CACHE_NAMESPACES.stores);
  await cacheService.invalidate(CACHE_NAMESPACES.catalog);
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
});

describe('Storefront cache (integration)', () => {
  it('caches stores and products, then invalidates both on admin store updates', async () => {
    const originalName = (await storesService.getStore(storeId)).name;
    await storesService.listPublicStores();
    const initialProducts = await catalogService.listStorefrontProducts(storeId);
    expect(initialProducts.store.name).toBe(originalName);

    await prisma.store.update({ where: { id: storeId }, data: { name: '数据库直改店名' } });
    await expect(storesService.getStore(storeId)).resolves.toMatchObject({ name: originalName });
    expect((await storesService.listPublicStores()).find((s) => s.id === storeId)?.name).toBe(
      originalName,
    );
    expect((await catalogService.listStorefrontProducts(storeId)).store.name).toBe(originalName);

    await storesService.updateStore(storeId, { isOpen: true });
    await expect(storesService.getStore(storeId)).resolves.toMatchObject({
      name: '数据库直改店名',
    });
    expect((await storesService.listPublicStores()).find((s) => s.id === storeId)?.name).toBe(
      '数据库直改店名',
    );
    expect((await catalogService.listStorefrontProducts(storeId)).store.name).toBe(
      '数据库直改店名',
    );
  });

  it('caches categories/products and invalidates on catalog and inventory writes', async () => {
    const before = await catalogService.listStorefrontProducts(storeId);
    const beforeProduct = before.products.find((product) => product.id === productId);
    expect(beforeProduct?.name).toBe('缓存测试商品A');
    expect(beforeProduct?.skus[0]?.availableStock).toBe(5);
    const categoriesBefore = await catalogService.listStorefrontCategories(storeId);
    expect(categoriesBefore.find((category) => category.id === categoryId)?.productCount).toBe(1);

    await prisma.product.update({ where: { id: productId }, data: { name: '数据库直改商品B' } });
    const cached = await catalogService.listStorefrontProducts(storeId);
    expect(cached.products.find((product) => product.id === productId)?.name).toBe(
      '缓存测试商品A',
    );

    await catalogService.updateProduct(productId, { description: '触发商品缓存失效' });
    const afterAdminUpdate = await catalogService.listStorefrontProducts(storeId);
    expect(afterAdminUpdate.products.find((product) => product.id === productId)?.name).toBe(
      '数据库直改商品B',
    );
    expect(
      (await catalogService.listStorefrontCategories(storeId)).find(
        (category) => category.id === categoryId,
      )?.productCount,
    ).toBe(1);

    const extraProduct = await prisma.product.create({
      data: { name: '直插测试商品', categoryId },
    });
    extraProductIds.push(extraProduct.id);
    const extraSku = await prisma.sku.create({
      data: { productId: extraProduct.id, name: '默认规格', priceCents: 200 },
    });
    await prisma.inventory.create({
      data: { storeId, skuId: extraSku.id, stock: 2, reserved: 0 },
    });
    expect(
      (await catalogService.listStorefrontCategories(storeId)).find(
        (category) => category.id === categoryId,
      )?.productCount,
    ).toBe(1);

    await catalogService.updateSku(skuId, { priceCents: 600 });
    expect(
      (await catalogService.listStorefrontCategories(storeId)).find(
        (category) => category.id === categoryId,
      )?.productCount,
    ).toBe(2);

    await inventoryService.updateStock(storeId, skuId, 3);
    const afterInventory = await catalogService.listStorefrontProducts(storeId);
    expect(
      afterInventory.products
        .find((product) => product.id === productId)
        ?.skus[0]?.availableStock,
    ).toBe(3);
  });
});
