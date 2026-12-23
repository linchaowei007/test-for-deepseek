import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogService } from './catalog.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const prismaService = prisma as unknown as PrismaService;
const inventoryService = new InventoryService(prismaService);
const testRunSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let uploadDir = '';
let catalogService: CatalogService;
let storeId = '';
const categoryIds: string[] = [];
const productIds: string[] = [];

let fruitCategoryId = '';
let disabledCategoryId = '';

interface SeedProductInput {
  name: string;
  description?: string;
  categoryId?: string | null;
  status?: 'ON_SALE' | 'OFF_SALE';
  skuStatus?: 'ON_SALE' | 'OFF_SALE';
}

async function seedProduct(input: SeedProductInput): Promise<string> {
  const product = await catalogService.createProduct({
    storeId,
    name: input.name,
    description: input.description,
    categoryId: input.categoryId,
    skus: [{ name: '标准规格', priceCents: 500, stock: 10 }],
  });
  productIds.push(product.id);
  if (input.status === 'OFF_SALE') {
    await catalogService.updateProduct(product.id, { status: 'OFF_SALE' });
  }
  if (input.skuStatus === 'OFF_SALE') {
    const sku = await prisma.sku.findFirstOrThrow({
      where: { productId: product.id },
      select: { id: true },
    });
    await catalogService.updateSku(sku.id, { status: 'OFF_SALE' });
  }
  return product.id;
}

beforeAll(async () => {
  uploadDir = await mkdtemp(join(tmpdir(), 'supermarket-catalog-category-'));
  catalogService = new CatalogService(
    prismaService,
    inventoryService,
    new StorageService(new LocalStorageDriver(uploadDir)),
  );

  const suffix = testRunSuffix;
  const store = await prisma.store.create({
    data: {
      name: `分类测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const fruit = await catalogService.createCategory({
    name: '水果',
    sortOrder: 20,
    enabled: true,
  });
  fruitCategoryId = fruit.id;
  categoryIds.push(fruit.id);

  const drinks = await catalogService.createCategory({
    name: '饮品',
    sortOrder: 10,
    enabled: true,
  });
  categoryIds.push(drinks.id);

  const disabled = await catalogService.createCategory({
    name: '停用分类',
    sortOrder: 1,
    enabled: false,
  });
  disabledCategoryId = disabled.id;
  categoryIds.push(disabled.id);

  await seedProduct({
    name: '红富士 Apple',
    description: '脆甜苹果',
    categoryId: fruitCategoryId,
  });
  await seedProduct({ name: '香蕉', description: '海南香蕉', categoryId: fruitCategoryId });
  await seedProduct({
    name: '100%纯果汁',
    description: '无添加',
    categoryId: fruitCategoryId,
  });
  await seedProduct({ name: '1000纯果汁', categoryId: fruitCategoryId });
  await seedProduct({ name: 'A_B零食', categoryId: fruitCategoryId });
  await seedProduct({ name: 'AXB零食', categoryId: fruitCategoryId });
  await seedProduct({ name: '反斜杠\\商品', categoryId: fruitCategoryId });
  for (let index = 1; index <= 5; index += 1) {
    await seedProduct({ name: `分页商品-${index}`, categoryId: fruitCategoryId });
  }
  await seedProduct({ name: '散装商品', description: '未分类商品' });
  await seedProduct({ name: '停用分类商品', categoryId: disabledCategoryId });
  await seedProduct({
    name: '下架商品',
    categoryId: fruitCategoryId,
    status: 'OFF_SALE',
  });
  await seedProduct({
    name: '仅下架规格',
    categoryId: fruitCategoryId,
    skuStatus: 'OFF_SALE',
  });
});

afterAll(async () => {
  if (storeId) {
    const inventories = await prisma.inventory.findMany({
      where: { storeId },
      select: { skuId: true },
    });
    const skuIds = inventories.map((inventory) => inventory.skuId);
    const skus =
      skuIds.length > 0
        ? await prisma.sku.findMany({
            where: { id: { in: skuIds } },
            select: { productId: true },
          })
        : [];
    const allProductIds = Array.from(
      new Set([...productIds, ...skus.map((sku) => sku.productId)]),
    );
    if (allProductIds.length > 0) {
      await prisma.inventory.deleteMany({ where: { storeId } });
      await prisma.sku.deleteMany({ where: { productId: { in: allProductIds } } });
      await prisma.productImage.deleteMany({ where: { productId: { in: allProductIds } } });
      await prisma.product.deleteMany({ where: { id: { in: allProductIds } } });
    }
  }
  if (categoryIds.length > 0) {
    await prisma.product.updateMany({
      where: { categoryId: { in: categoryIds } },
      data: { categoryId: null },
    });
    await prisma.category.deleteMany({ where: { id: { in: categoryIds } } });
  }
  await prisma.product.updateMany({
    where: { category: { name: { contains: testRunSuffix } } },
    data: { categoryId: null },
  });
  await prisma.category.deleteMany({ where: { name: { contains: testRunSuffix } } });
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  await prisma.$disconnect();
  if (uploadDir) {
    await rm(uploadDir, { recursive: true, force: true });
  }
});

describe('storefront categories', () => {
  it('returns only enabled categories ordered by sortOrder with visible product counts', async () => {
    const categories = await catalogService.listStorefrontCategories(storeId);

    const ownCategories = categories.filter((category) => categoryIds.includes(category.id));
    expect(ownCategories.map((category) => category.name)).toEqual(['饮品', '水果']);
    const fruit = ownCategories.find((category) => category.id === fruitCategoryId);
    // 7 regular visible products + 5 pagination products; off-sale and off-sale-SKU excluded.
    expect(fruit?.productCount).toBe(12);
    expect(categories.some((category) => category.id === disabledCategoryId)).toBe(false);
  });

  it('rejects unknown stores', async () => {
    await expect(
      catalogService.listStorefrontCategories('missing-store-id'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', httpStatus: 404 });
  });
});

describe('storefront product listing', () => {
  it('keeps the legacy unpaginated response and hides disabled categories and off-sale items', async () => {
    const result = await catalogService.listStorefrontProducts(storeId);

    expect(result.store.id).toBe(storeId);
    expect(result.pagination.page).toBe(1);
    expect(result.pagination.total).toBe(result.products.length);
    expect(result.pagination.totalPages).toBe(1);
    expect(result.pagination.hasMore).toBe(false);
    expect(result.products.length).toBeGreaterThanOrEqual(13);
    const names = result.products.map((product) => product.name);
    expect(names).toContain('散装商品');
    expect(names).toContain('分页商品-1');
    expect(names).not.toContain('停用分类商品');
    expect(names).not.toContain('下架商品');
    expect(names).not.toContain('仅下架规格');

    const uncategorized = result.products.find((product) => product.name === '散装商品');
    expect(uncategorized?.categoryId).toBeNull();
  });

  it('filters by an enabled category', async () => {
    const result = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
    });

    expect(result.products).toHaveLength(12);
    expect(result.products.every((product) => product.categoryId === fruitCategoryId)).toBe(true);
    expect(result.products.some((product) => product.name === '散装商品')).toBe(false);
  });

  it('returns no products for a disabled category', async () => {
    const result = await catalogService.listStorefrontProducts(storeId, {
      categoryId: disabledCategoryId,
    });

    expect(result.products).toEqual([]);
    expect(result.pagination.total).toBe(0);
    expect(result.pagination.hasMore).toBe(false);
  });

  it('searches product names and descriptions', async () => {
    const byName = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '香蕉',
    });
    expect(byName.products.map((product) => product.name)).toEqual(['香蕉']);

    const byDescription = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '脆甜',
    });
    expect(byDescription.products.map((product) => product.name)).toEqual(['红富士 Apple']);

    const caseInsensitive = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: 'apple',
    });
    expect(caseInsensitive.products.map((product) => product.name)).toEqual(['红富士 Apple']);
  });

  it('treats %, _ and backslash as literal characters in keyword search', async () => {
    const percent = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '100%',
    });
    expect(percent.products.map((product) => product.name)).toEqual(['100%纯果汁']);

    const rawPercent = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '%',
    });
    expect(rawPercent.products.map((product) => product.name)).toEqual(['100%纯果汁']);

    const underscore = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: 'A_B',
    });
    expect(underscore.products.map((product) => product.name)).toEqual(['A_B零食']);

    const rawUnderscore = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '_',
    });
    expect(rawUnderscore.products.map((product) => product.name)).toEqual(['A_B零食']);

    const backslash = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '\\',
    });
    expect(backslash.products.map((product) => product.name)).toEqual(['反斜杠\\商品']);
  });

  it('combines category and keyword filters', async () => {
    const result = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '果汁',
    });

    expect(result.products.map((product) => product.name).sort()).toEqual(
      ['100%纯果汁', '1000纯果汁'].sort(),
    );
  });

  it('paginates results without duplicates and reports hasMore', async () => {
    const first = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '分页商品',
      page: 1,
      pageSize: 2,
    });
    expect(first.products).toHaveLength(2);
    expect(first.pagination).toEqual({
      page: 1,
      pageSize: 2,
      total: 5,
      totalPages: 3,
      hasMore: true,
    });

    const second = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '分页商品',
      page: 2,
      pageSize: 2,
    });
    const third = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '分页商品',
      page: 3,
      pageSize: 2,
    });
    const fourth = await catalogService.listStorefrontProducts(storeId, {
      categoryId: fruitCategoryId,
      keyword: '分页商品',
      page: 4,
      pageSize: 2,
    });

    expect(third.products).toHaveLength(1);
    expect(third.pagination.hasMore).toBe(false);
    expect(fourth.products).toEqual([]);
    expect(fourth.pagination.hasMore).toBe(false);

    const allNames = [...first.products, ...second.products, ...third.products].map(
      (product) => product.name,
    );
    expect(new Set(allNames).size).toBe(5);
  });
});

describe('admin category management', () => {
  it('creates, updates, lists and soft-deletes categories while keeping products uncategorized', async () => {
    const created = await catalogService.createCategory({
      name: '临时分类',
      sortOrder: 99,
      enabled: true,
    });
    categoryIds.push(created.id);
    expect(created).toMatchObject({ name: '临时分类', sortOrder: 99, enabled: true, productCount: 0 });

    const updated = await catalogService.updateCategory(created.id, {
      name: '重命名分类',
      sortOrder: 98,
      enabled: false,
    });
    expect(updated).toMatchObject({ name: '重命名分类', sortOrder: 98, enabled: false });

    const product = await catalogService.createProduct({
      storeId,
      name: '待删除分类商品',
      categoryId: created.id,
      skus: [{ name: '标准规格', priceCents: 300, stock: 3 }],
    });
    productIds.push(product.id);
    expect(product.categoryId).toBe(created.id);

    const adminProducts = await catalogService.listAdminProducts(storeId);
    const listed = adminProducts.find((entry) => entry.id === product.id);
    expect(listed?.categoryId).toBe(created.id);
    expect(listed?.category).toEqual({ id: created.id, name: '重命名分类', enabled: false });

    const adminCategories = await catalogService.listAdminCategories();
    expect(adminCategories.find((category) => category.id === created.id)?.productCount).toBe(1);

    const deleted = await catalogService.deleteCategory(created.id);
    expect(deleted).toEqual({
      id: created.id,
      name: '重命名分类',
      uncategorizedProductCount: 1,
    });

    const preserved = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
    expect(preserved.categoryId).toBeNull();
    const softDeleted = await prisma.category.findUniqueOrThrow({ where: { id: created.id } });
    expect(softDeleted.deletedAt).not.toBeNull();
    expect(softDeleted.enabled).toBe(false);

    const afterDelete = await catalogService.listAdminCategories();
    expect(afterDelete.some((category) => category.id === created.id)).toBe(false);
    await expect(catalogService.deleteCategory(created.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      httpStatus: 404,
    });

    const storefront = await catalogService.listStorefrontProducts(storeId, {
      keyword: '待删除分类商品',
    });
    expect(storefront.products.map((entry) => entry.id)).toEqual([product.id]);
    expect(storefront.products[0]?.categoryId).toBeNull();
  });

  it('rejects duplicate active category names on create and update', async () => {
    const baseName = `重名校验分类-${testRunSuffix}`;
    const first = await catalogService.createCategory({ name: baseName });
    categoryIds.push(first.id);

    await expect(
      catalogService.createCategory({ name: baseName }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      httpStatus: 409,
      message: expect.stringContaining('分类名称已存在'),
    });
    await expect(
      catalogService.createCategory({ name: `  ${baseName}  ` }),
    ).rejects.toMatchObject({ code: 'CONFLICT', httpStatus: 409 });

    const caseName = `UniqueSnack${testRunSuffix}`;
    const caseVariant = await catalogService.createCategory({ name: caseName });
    categoryIds.push(caseVariant.id);
    await expect(
      catalogService.createCategory({ name: caseName.toLowerCase() }),
    ).rejects.toMatchObject({ code: 'CONFLICT', httpStatus: 409 });

    const second = await catalogService.createCategory({
      name: `待重命名分类-${testRunSuffix}`,
    });
    categoryIds.push(second.id);
    await expect(
      catalogService.updateCategory(second.id, { name: baseName }),
    ).rejects.toMatchObject({ code: 'CONFLICT', httpStatus: 409 });
    await expect(
      catalogService.updateCategory(first.id, { name: baseName, sortOrder: 5 }),
    ).resolves.toMatchObject({ name: baseName, sortOrder: 5 });

    const reusableName = `可复用分类名-${testRunSuffix}`;
    const deleted = await catalogService.createCategory({ name: reusableName });
    categoryIds.push(deleted.id);
    await catalogService.deleteCategory(deleted.id);
    const reused = await catalogService.createCategory({ name: reusableName });
    categoryIds.push(reused.id);
    expect(reused.name).toBe(reusableName);
  });

  it('serializes concurrent creates with the same category name', async () => {
    const concurrentName = `并发重名分类-${testRunSuffix}`;
    const results = await Promise.allSettled([
      catalogService.createCategory({ name: concurrentName }),
      catalogService.createCategory({ name: concurrentName }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ code: 'CONFLICT', httpStatus: 409 }),
    });
    if (fulfilled[0]?.status === 'fulfilled') {
      categoryIds.push(fulfilled[0].value.id);
    }
  });

  it('assigns and clears product categories through updateProduct', async () => {
    const category = await catalogService.createCategory({ name: '可切换分类' });
    categoryIds.push(category.id);
    const product = await catalogService.createProduct({
      storeId,
      name: '分类切换商品',
      skus: [{ name: '标准规格', priceCents: 400, stock: 4 }],
    });
    productIds.push(product.id);
    expect(product.categoryId).toBeNull();

    const assigned = await catalogService.updateProduct(product.id, { categoryId: category.id });
    expect(assigned.categoryId).toBe(category.id);
    expect(assigned.category).toEqual({ id: category.id, name: '可切换分类', enabled: true });

    const cleared = await catalogService.updateProduct(product.id, { categoryId: null });
    expect(cleared.categoryId).toBeNull();
    expect(cleared.category).toBeNull();
  });

  it('rejects assigning a missing or deleted category to a product', async () => {
    await expect(
      catalogService.createProduct({
        storeId,
        name: '非法分类商品',
        categoryId: 'missing-category-id',
        skus: [{ name: '标准规格', priceCents: 100, stock: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', httpStatus: 400 });

    const existing = productIds[0];
    if (!existing) {
      throw new Error('expected seeded product');
    }
    await expect(
      catalogService.updateProduct(existing, { categoryId: 'missing-category-id' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', httpStatus: 400 });
  });
});
