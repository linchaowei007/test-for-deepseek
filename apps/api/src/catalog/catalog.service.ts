import { Injectable } from '@nestjs/common';
import { PricingMode, ProductStatus, SkuStatus } from '@prisma/client';
import { AppError, ErrorCode } from '@supermarket/shared';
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
  skus: CreateSkuInput[];
}

export interface UpdateSkuInput {
  name?: string;
  priceCents?: number;
  pricingMode?: PricingMode;
  status?: SkuStatus;
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
  ) {}

  async listAdminProducts(storeId: string): Promise<
    Array<{
      id: string;
      name: string;
      description: string | null;
      status: ProductStatus;
      createdAt: Date;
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

  createProduct(input: CreateProductInput): Promise<{
    id: string;
    name: string;
    description: string | null;
    status: ProductStatus;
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
        skus,
      };
    });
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
