import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PricingMode, ProductStatus, SkuStatus } from '@prisma/client';
import { AppError, ErrorCode } from '@supermarket/shared';
import { decodeImageUpload } from '../integrations/storage/image-upload';
import { assertSafeObjectKey } from '../integrations/storage/object-key';
import { StorageService } from '../integrations/storage/storage.service';
import { InventoryService } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';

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
  status?: ProductStatus;
  imageObjectKeys?: string[];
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

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly storageService: StorageService,
  ) {}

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

    return this.prisma.$transaction(async (tx) => {
      const store = await tx.store.findFirst({
        where: { id: input.storeId, deletedAt: null },
        select: { id: true },
      });
      if (!store) {
        throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
      }

      const product = await tx.product.create({
        data: {
          name: input.name,
          description: input.description ?? null,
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
        status: product.status,
        images: this.toProductImages(images),
        skus,
      };
    });
  }

  async updateProduct(
    productId: string,
    input: UpdateProductInput,
  ): Promise<{
    id: string;
    name: string;
    description: string | null;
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
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${productId} FOR UPDATE`;
      const current = await tx.product.findFirst({
        where: { id: productId, deletedAt: null },
        include: { images: { orderBy: productImageOrderBy } },
      });
      if (!current) {
        throw new AppError(ErrorCode.NOT_FOUND, '商品不存在', 404);
      }
      if (input.name !== undefined || input.description !== undefined || input.status !== undefined) {
        await tx.product.update({
          where: { id: productId },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.description !== undefined
              ? { description: input.description.length > 0 ? input.description : null }
              : {}),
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
        include: { images: { orderBy: productImageOrderBy } },
      });
      return { updated: saved, removedKeys: removed };
    });

    for (const objectKey of removedKeys) {
      await this.cleanupOrphanImage(objectKey);
    }

    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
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

    return this.prisma.sku.update({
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
  }

  async listStorefrontProducts(storeId: string): Promise<{
    store: {
      id: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
      isOpen: boolean;
      deliveryRadiusKm: number;
    };
    products: Array<{
      id: string;
      name: string;
      description: string | null;
      images: ProductImageView[];
      skus: Array<{
        id: string;
        name: string;
        priceCents: number;
        pricingMode: PricingMode;
        availableStock: number;
      }>;
    }>;
  }> {
    const store = await this.prisma.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        isOpen: true,
        deliveryRadiusKm: true,
      },
    });
    if (!store) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }

    const products = await this.prisma.product.findMany({
      where: {
        deletedAt: null,
        status: 'ON_SALE',
        skus: { some: { deletedAt: null, status: 'ON_SALE' } },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        images: { orderBy: productImageOrderBy },
        skus: {
          where: { deletedAt: null, status: 'ON_SALE' },
          orderBy: { createdAt: 'asc' },
          include: { inventories: { where: { storeId } } },
        },
      },
    });

    return {
      store,
      products: products.map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        images: this.toProductImages(product.images),
        skus: product.skus.map((sku) => ({
          id: sku.id,
          name: sku.name,
          priceCents: sku.priceCents,
          pricingMode: sku.pricingMode,
          availableStock: sku.inventories[0]?.stock ?? 0,
        })),
      })),
    };
  }
}
