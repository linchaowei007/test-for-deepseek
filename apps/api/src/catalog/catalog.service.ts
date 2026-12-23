import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { Prisma, PricingMode, ProductStatus, SkuStatus } from '@prisma/client';
import { AppError, ErrorCode, isStoreOpenAt } from '@supermarket/shared';
import { decodeImageUpload } from '../integrations/storage/image-upload';
import { assertSafeObjectKey } from '../integrations/storage/object-key';
import { StorageService } from '../integrations/storage/storage.service';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CACHE_NAMESPACES,
  CacheService,
  STOREFRONT_CACHE_TTL_SECONDS,
} from '../redis/cache.service';
import { StoreClock } from '../stores/store-clock';
import { escapeLikeKeyword } from './catalog-query';

export interface CreateSkuInput {
  name: string;
  priceCents: number;
  pricingMode?: PricingMode;
  stock: number;
}

export interface CreateProductInput {
  storeId: string;
  name: string;
  description?: string;
  categoryId?: string | null;
  imageObjectKeys?: string[];
  skus: CreateSkuInput[];
}

export interface UpdateSkuInput {
  name?: string;
  priceCents?: number;
  pricingMode?: PricingMode;
  status?: SkuStatus;
}

export interface UpdateProductInput {
  name?: string;
  description?: string;
  categoryId?: string | null;
  status?: ProductStatus;
  imageObjectKeys?: string[];
}

export interface CreateCategoryInput {
  name: string;
  sortOrder?: number;
  enabled?: boolean;
}

export interface UpdateCategoryInput {
  name?: string;
  sortOrder?: number;
  enabled?: boolean;
}

export interface ProductCategorySummary {
  id: string;
  name: string;
  enabled: boolean;
}

export interface AdminCategoryView {
  id: string;
  name: string;
  sortOrder: number;
  enabled: boolean;
  productCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface StorefrontCategoryView {
  id: string;
  name: string;
  sortOrder: number;
  productCount: number;
}

export interface StorefrontProductQuery {
  categoryId?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface StorefrontPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface ProductImageView {
  id: string;
  objectKey: string;
  url: string;
  sortOrder: number;
}

export interface UploadProductImageResult {
  objectKey: string;
  url: string;
  contentType: string;
  size: number;
}

export interface DiscardUploadedImagesResult {
  deleted: string[];
  retained: string[];
}

const PRODUCT_IMAGE_PREFIX = 'products/';

const productImageOrderBy = [
  { sortOrder: 'asc' as const },
  { createdAt: 'asc' as const },
];

const activeStorefrontProductWhere: Prisma.ProductWhereInput = {
  deletedAt: null,
  status: ProductStatus.ON_SALE,
  skus: { some: { deletedAt: null, status: SkuStatus.ON_SALE } },
};

const visibleStorefrontCategoryWhere: Prisma.ProductWhereInput = {
  OR: [
    { categoryId: null },
    { category: { is: { deletedAt: null, enabled: true } } },
  ],
};

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly storageService: StorageService,
    private readonly clock: StoreClock = new StoreClock(),
    @Optional() private readonly cache?: CacheService,
  ) {}

  private productListCacheKey(storeId: string, query: StorefrontProductQuery): string {
    const normalizedQuery = JSON.stringify([
      query.categoryId ?? null,
      query.keyword?.trim() || null,
      query.page ?? null,
      query.pageSize ?? null,
    ]);
    const digest = createHash('sha1').update(normalizedQuery).digest('hex');
    return `store:${storeId}:products:${digest}`;
  }

  private async invalidateCatalogCache(): Promise<void> {
    await this.cache?.invalidate(CACHE_NAMESPACES.catalog);
  }

  private categorySummary(category: {
    id: string;
    name: string;
    enabled: boolean;
  }): ProductCategorySummary {
    return { id: category.id, name: category.name, enabled: category.enabled };
  }

  private toAdminCategory(category: {
    id: string;
    name: string;
    sortOrder: number;
    enabled: boolean;
    createdAt: Date;
    updatedAt: Date;
    _count: { products: number };
  }): AdminCategoryView {
    return {
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      enabled: category.enabled,
      productCount: category._count.products,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
    };
  }

  private normalizeCategoryName(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '分类名称不能为空', 400);
    }
    return trimmed;
  }

  private async ensureCategoryNameAvailable(
    tx: Prisma.TransactionClient,
    name: string,
    excludeCategoryId?: string,
  ): Promise<void> {
    // 软删除记录不参与重名校验，因此无法用唯一索引约束，只能串行化应用层校验。
    const duplicate = await tx.category.findFirst({
      where: {
        name,
        deletedAt: null,
        ...(excludeCategoryId ? { id: { not: excludeCategoryId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppError(ErrorCode.CONFLICT, '分类名称已存在', 409);
    }
  }

  private async lockAssignableCategory(
    tx: Prisma.TransactionClient,
    categoryId: string,
  ): Promise<{ id: string; name: string; enabled: boolean }> {
    await tx.$queryRaw`SELECT id FROM categories WHERE id = ${categoryId} FOR UPDATE`;
    const category = await tx.category.findFirst({
      where: { id: categoryId, deletedAt: null },
      select: { id: true, name: true, enabled: true },
    });
    if (!category) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '分类不存在', 400);
    }
    return category;
  }

  async listAdminCategories(): Promise<AdminCategoryView[]> {
    const categories = await this.prisma.category.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      include: {
        _count: { select: { products: { where: { deletedAt: null } } } },
      },
    });
    return categories.map((category) => this.toAdminCategory(category));
  }

  async createCategory(input: CreateCategoryInput): Promise<AdminCategoryView> {
    const name = this.normalizeCategoryName(input.name);
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM categories WHERE deleted_at IS NULL FOR UPDATE`;
      await this.ensureCategoryNameAvailable(tx, name);
      const category = await tx.category.create({
        data: {
          name,
          sortOrder: input.sortOrder ?? 0,
          enabled: input.enabled ?? true,
        },
        include: {
          _count: { select: { products: { where: { deletedAt: null } } } },
        },
      });
      return this.toAdminCategory(category);
    });
    await this.invalidateCatalogCache();
    return created;
  }

  async updateCategory(
    categoryId: string,
    input: UpdateCategoryInput,
  ): Promise<AdminCategoryView> {
    const name = input.name !== undefined ? this.normalizeCategoryName(input.name) : undefined;
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM categories WHERE deleted_at IS NULL FOR UPDATE`;
      const existing = await tx.category.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) {
        throw new AppError(ErrorCode.NOT_FOUND, '分类不存在', 404);
      }
      if (name !== undefined) {
        await this.ensureCategoryNameAvailable(tx, name, categoryId);
      }
      const category = await tx.category.update({
        where: { id: categoryId },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        },
        include: {
          _count: { select: { products: { where: { deletedAt: null } } } },
        },
      });
      return this.toAdminCategory(category);
    });
    await this.invalidateCatalogCache();
    return updated;
  }

  async deleteCategory(categoryId: string): Promise<{
    id: string;
    name: string;
    uncategorizedProductCount: number;
  }> {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM categories WHERE id = ${categoryId} FOR UPDATE`;
      const category = await tx.category.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!category) {
        throw new AppError(ErrorCode.NOT_FOUND, '分类不存在', 404);
      }
      const updatedProducts = await tx.product.updateMany({
        where: { categoryId },
        data: { categoryId: null },
      });
      await tx.category.update({
        where: { id: categoryId },
        data: { deletedAt: new Date(), enabled: false },
      });
      return {
        id: category.id,
        name: category.name,
        uncategorizedProductCount: updatedProducts.count,
      };
    });
    await this.invalidateCatalogCache();
    return result;
  }

  async listStorefrontCategories(storeId: string): Promise<StorefrontCategoryView[]> {
    const loader = async (): Promise<StorefrontCategoryView[]> => {
      const store = await this.prisma.store.findFirst({
        where: { id: storeId, deletedAt: null },
        select: { id: true },
      });
      if (!store) {
        throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
      }

      const categories = await this.prisma.category.findMany({
        where: { deletedAt: null, enabled: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          sortOrder: true,
          _count: {
            select: { products: { where: activeStorefrontProductWhere } },
          },
        },
      });
      return categories.map((category) => ({
        id: category.id,
        name: category.name,
        sortOrder: category.sortOrder,
        productCount: category._count.products,
      }));
    };

    if (!this.cache) {
      return loader();
    }
    return this.cache.getOrSet(
      CACHE_NAMESPACES.catalog,
      `store:${storeId}:categories`,
      STOREFRONT_CACHE_TTL_SECONDS,
      loader,
    );
  }

  private toProductImages(
    images: Array<{ id: string; objectKey: string; sortOrder: number }>,
  ): ProductImageView[] {
    return images.map((image) => ({
      id: image.id,
      objectKey: image.objectKey,
      sortOrder: image.sortOrder,
      url: this.storageService.getPublicUrl(image.objectKey),
    }));
  }

  private async validateImageObjectKeys(objectKeys: string[] | undefined): Promise<void> {
    if (!objectKeys) {
      return;
    }
    if (new Set(objectKeys).size !== objectKeys.length) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '图片列表包含重复图片', 400);
    }
    for (const objectKey of objectKeys) {
      assertSafeObjectKey(objectKey);
      if (!objectKey.startsWith(PRODUCT_IMAGE_PREFIX)) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `图片对象键必须以 ${PRODUCT_IMAGE_PREFIX} 开头: ${objectKey}`,
          400,
        );
      }
      if (!(await this.storageService.exists(objectKey))) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, `图片不存在或已失效: ${objectKey}`, 400);
      }
    }
  }

  private async isImageReferenced(objectKey: string): Promise<boolean> {
    const productRefs = await this.prisma.productImage.count({
      where: { objectKey },
    });
    if (productRefs > 0) {
      return true;
    }
    const url = this.storageService.getPublicUrl(objectKey);
    const orderRefs = await this.prisma.orderItem.count({ where: { productImageUrl: url } });
    return orderRefs > 0;
  }

  private async cleanupOrphanImage(objectKey: string): Promise<void> {
    if (await this.isImageReferenced(objectKey)) {
      return;
    }
    try {
      await this.storageService.delete(objectKey);
    } catch {
      // 对象清理失败不影响商品图片解绑
    }
  }

  async discardUploadedImages(objectKeys: string[]): Promise<DiscardUploadedImagesResult> {
    if (new Set(objectKeys).size !== objectKeys.length) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '图片列表包含重复图片', 400);
    }
    for (const objectKey of objectKeys) {
      assertSafeObjectKey(objectKey);
      if (!objectKey.startsWith(PRODUCT_IMAGE_PREFIX)) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `图片对象键必须以 ${PRODUCT_IMAGE_PREFIX} 开头: ${objectKey}`,
          400,
        );
      }
    }

    const deleted: string[] = [];
    const retained: string[] = [];
    for (const objectKey of objectKeys) {
      if (await this.isImageReferenced(objectKey)) {
        retained.push(objectKey);
        continue;
      }
      try {
        await this.storageService.delete(objectKey);
        deleted.push(objectKey);
      } catch {
        retained.push(objectKey);
      }
    }
    return { deleted, retained };
  }

  async uploadImage(base64Data: string): Promise<UploadProductImageResult> {
    const decoded = decodeImageUpload(base64Data);
    const objectKey = `products/${randomUUID()}.${decoded.ext}`;
    await this.storageService.put(objectKey, decoded.data, decoded.contentType);
    return {
      objectKey,
      url: this.storageService.getPublicUrl(objectKey),
      contentType: decoded.contentType,
      size: decoded.data.length,
    };
  }

  async listAdminProducts(storeId: string): Promise<
    Array<{
      id: string;
      name: string;
      description: string | null;
      categoryId: string | null;
      category: ProductCategorySummary | null;
      status: ProductStatus;
      createdAt: Date;
      images: ProductImageView[];
      skus: Array<{
        id: string;
        name: string;
        priceCents: number;
        pricingMode: PricingMode;
        status: SkuStatus;
        stock: number;
        reserved: number;
      }>;
    }>
  > {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: { id: true },
    });
    if (!store) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }

    const products = await this.prisma.product.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        category: { select: { id: true, name: true, enabled: true, deletedAt: true } },
        images: { orderBy: productImageOrderBy },
        skus: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          include: { inventories: { where: { storeId } } },
        },
      },
    });

    return products.map((product) => ({
      id: product.id,
      name: product.name,
      description: product.description,
      categoryId: product.categoryId,
      category:
        product.category && product.category.deletedAt === null
          ? this.categorySummary(product.category)
          : null,
      status: product.status,
      createdAt: product.createdAt,
      images: this.toProductImages(product.images),
      skus: product.skus.map((sku) => {
        const inventory = sku.inventories[0];
        return {
          id: sku.id,
          name: sku.name,
          priceCents: sku.priceCents,
          pricingMode: sku.pricingMode,
          status: sku.status,
          stock: inventory?.stock ?? 0,
          reserved: inventory?.reserved ?? 0,
        };
      }),
    }));
  }

  async createProduct(input: CreateProductInput): Promise<{
    id: string;
    name: string;
    description: string | null;
    categoryId: string | null;
    category: ProductCategorySummary | null;
    status: ProductStatus;
    images: ProductImageView[];
    skus: Array<{
      id: string;
      name: string;
      priceCents: number;
      pricingMode: PricingMode;
      status: SkuStatus;
      stock: number;
      reserved: number;
    }>;
  }> {
    await this.validateImageObjectKeys(input.imageObjectKeys);

    const created = await this.prisma.$transaction(async (tx) => {
      const store = await tx.store.findFirst({
        where: { id: input.storeId, deletedAt: null },
        select: { id: true },
      });
      if (!store) {
        throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
      }

      const category = input.categoryId
        ? await this.lockAssignableCategory(tx, input.categoryId)
        : null;

      const product = await tx.product.create({
        data: {
          name: input.name,
          description: input.description ?? null,
          categoryId: input.categoryId ?? null,
        },
      });

      const imageKeys = input.imageObjectKeys ?? [];
      if (imageKeys.length > 0) {
        await tx.productImage.createMany({
          data: imageKeys.map((objectKey, index) => ({
            productId: product.id,
            objectKey,
            sortOrder: index,
          })),
        });
      }
      const images = await tx.productImage.findMany({
        where: { productId: product.id },
        orderBy: productImageOrderBy,
      });

      const skus = [];
      for (const skuInput of input.skus) {
        const sku = await tx.sku.create({
          data: {
            productId: product.id,
            name: skuInput.name,
            priceCents: skuInput.priceCents,
            pricingMode: skuInput.pricingMode ?? PricingMode.PIECE,
          },
        });
        const inventory = await this.inventoryService.setStock(
          tx,
          input.storeId,
          sku.id,
          skuInput.stock,
        );
        skus.push({
          id: sku.id,
          name: sku.name,
          priceCents: sku.priceCents,
          pricingMode: sku.pricingMode,
          status: sku.status,
          stock: inventory.stock,
          reserved: inventory.reserved,
        });
      }

      return {
        id: product.id,
        name: product.name,
        description: product.description,
        categoryId: product.categoryId,
        category: category ? this.categorySummary(category) : null,
        status: product.status,
        images: this.toProductImages(images),
        skus,
      };
    });
    await this.invalidateCatalogCache();
    return created;
  }

  async updateProduct(
    productId: string,
    input: UpdateProductInput,
  ): Promise<{
    id: string;
    name: string;
    description: string | null;
    categoryId: string | null;
    category: ProductCategorySummary | null;
    status: ProductStatus;
    updatedAt: Date;
    images: ProductImageView[];
  }> {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, '商品不存在', 404);
    }
    await this.validateImageObjectKeys(input.imageObjectKeys);

    const { updated, removedKeys } = await this.prisma.$transaction(async (tx) => {
      if (input.categoryId) {
        await this.lockAssignableCategory(tx, input.categoryId);
      }
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`;
      const current = await tx.product.findFirst({
        where: { id: productId, deletedAt: null },
        include: { images: { orderBy: productImageOrderBy } },
      });
      if (!current) {
        throw new AppError(ErrorCode.NOT_FOUND, '商品不存在', 404);
      }
      if (
        input.name !== undefined ||
        input.description !== undefined ||
        input.categoryId !== undefined ||
        input.status !== undefined
      ) {
        await tx.product.update({
          where: { id: productId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined
              ? { description: input.description.length > 0 ? input.description : null }
              : {}),
            ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
          },
        });
      }
      if (input.imageObjectKeys !== undefined) {
        await tx.productImage.deleteMany({ where: { productId } });
        if (input.imageObjectKeys.length > 0) {
          await tx.productImage.createMany({
            data: input.imageObjectKeys.map((objectKey, index) => ({
              productId,
              objectKey,
              sortOrder: index,
            })),
          });
        }
      }
      const nextKeys =
        input.imageObjectKeys !== undefined ? new Set(input.imageObjectKeys) : null;
      const removed = nextKeys
        ? current.images
            .map((image) => image.objectKey)
            .filter((objectKey) => !nextKeys.has(objectKey))
        : [];
      const saved = await tx.product.findUniqueOrThrow({
        where: { id: productId },
        include: {
          category: { select: { id: true, name: true, enabled: true, deletedAt: true } },
          images: { orderBy: productImageOrderBy },
        },
      });
      return { updated: saved, removedKeys: removed };
    });

    for (const objectKey of removedKeys) {
      await this.cleanupOrphanImage(objectKey);
    }
    await this.invalidateCatalogCache();

    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      categoryId: updated.categoryId,
      category:
        updated.category && updated.category.deletedAt === null
          ? this.categorySummary(updated.category)
          : null,
      status: updated.status,
      updatedAt: updated.updatedAt,
      images: this.toProductImages(updated.images),
    };
  }

  async updateSku(skuId: string, input: UpdateSkuInput): Promise<{
    id: string;
    productId: string;
    name: string;
    priceCents: number;
    pricingMode: PricingMode;
    status: SkuStatus;
  }> {
    const sku = await this.prisma.sku.findFirst({
      where: { id: skuId, deletedAt: null },
      select: { id: true },
    });
    if (!sku) {
      throw new AppError(ErrorCode.NOT_FOUND, 'SKU 不存在', 404);
    }

    const updated = await this.prisma.sku.update({
      where: { id: skuId },
      data: input,
      select: {
        id: true,
        productId: true,
        name: true,
        priceCents: true,
        pricingMode: true,
        status: true,
      },
    });
    await this.invalidateCatalogCache();
    return updated;
  }

  async listStorefrontProducts(
    storeId: string,
    query: StorefrontProductQuery = {},
  ): Promise<{
    store: {
      id: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
      isOpen: boolean;
      openTime: string | null;
      closeTime: string | null;
      effectiveOpen: boolean;
      deliveryRadiusKm: number;
    };
    products: Array<{
      id: string;
      name: string;
      description: string | null;
      categoryId: string | null;
      images: ProductImageView[];
      skus: Array<{
        id: string;
        name: string;
        priceCents: number;
        pricingMode: PricingMode;
        availableStock: number;
      }>;
    }>;
    pagination: StorefrontPagination;
  }> {
    const loader = async () => {
      const store = await this.prisma.store.findFirst({
        where: { id: storeId, deletedAt: null },
        select: {
          id: true,
          name: true,
          address: true,
          latitude: true,
          longitude: true,
          isOpen: true,
          openTime: true,
          closeTime: true,
          deliveryRadiusKm: true,
        },
      });
      if (!store) {
        throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
      }

      const filters: Prisma.ProductWhereInput[] = [
        activeStorefrontProductWhere,
        visibleStorefrontCategoryWhere,
      ];
      if (query.categoryId) {
        filters.push({
          categoryId: query.categoryId,
          category: { is: { deletedAt: null, enabled: true } },
        });
      }
      const keyword = query.keyword?.trim();
      if (keyword) {
        const pattern = escapeLikeKeyword(keyword);
        filters.push({
          OR: [
            { name: { contains: pattern } },
            { description: { contains: pattern } },
          ],
        });
      }
      const where: Prisma.ProductWhereInput = { AND: filters };

      const paginated = query.page !== undefined || query.pageSize !== undefined;
      const page = paginated ? (query.page ?? 1) : 1;
      const pageSize = paginated ? (query.pageSize ?? 20) : 0;

      const [total, products] = await Promise.all([
        this.prisma.product.count({ where }),
        this.prisma.product.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          ...(paginated ? { skip: (page - 1) * pageSize, take: pageSize } : {}),
          include: {
            images: { orderBy: productImageOrderBy },
            skus: {
              where: { deletedAt: null, status: 'ON_SALE' },
              orderBy: { createdAt: 'asc' },
              include: { inventories: { where: { storeId } } },
            },
          },
        }),
      ]);

      const effectivePageSize = paginated ? pageSize : total;
      return {
        store: {
          ...store,
          effectiveOpen: isStoreOpenAt(store, this.clock.now()),
        },
        products: products.map((product) => ({
          id: product.id,
          name: product.name,
          description: product.description,
          categoryId: product.categoryId,
          images: this.toProductImages(product.images),
          skus: product.skus.map((sku) => ({
            id: sku.id,
            name: sku.name,
            priceCents: sku.priceCents,
            pricingMode: sku.pricingMode,
            availableStock: sku.inventories[0]?.stock ?? 0,
          })),
        })),
        pagination: {
          page,
          pageSize: effectivePageSize,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / effectivePageSize),
          hasMore: paginated ? page * pageSize < total : false,
        },
      };
    };

    const result = this.cache
      ? await this.cache.getOrSet(
          CACHE_NAMESPACES.catalog,
          this.productListCacheKey(storeId, query),
          STOREFRONT_CACHE_TTL_SECONDS,
          loader,
        )
      : await loader();
    return {
      ...result,
      store: {
        ...result.store,
        effectiveOpen: isStoreOpenAt(result.store, this.clock.now()),
      },
    };
  }
}
