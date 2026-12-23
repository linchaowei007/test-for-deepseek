import type { Prisma } from '@prisma/client';
import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CACHE_NAMESPACES, CacheService } from '../redis/cache.service';

export interface StockItem {
  skuId: string;
  quantity: number;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async reserve(tx: Prisma.TransactionClient, storeId: string, items: StockItem[]): Promise<void> {
    const sortedItems = [...items].sort((a, b) => a.skuId.localeCompare(b.skuId));
    for (const item of sortedItems) {
      const result = await tx.inventory.updateMany({
        where: {
          storeId,
          skuId: item.skuId,
          stock: { gte: item.quantity },
        },
        data: {
          stock: { decrement: item.quantity },
          reserved: { increment: item.quantity },
        },
      });
      if (result.count !== 1) {
        throw new AppError(ErrorCode.INSUFFICIENT_STOCK, `SKU ${item.skuId} 库存不足`, 409);
      }
    }
  }

  async release(tx: Prisma.TransactionClient, storeId: string, items: StockItem[]): Promise<void> {
    const sortedItems = [...items].sort((a, b) => a.skuId.localeCompare(b.skuId));
    for (const item of sortedItems) {
      const result = await tx.inventory.updateMany({
        where: {
          storeId,
          skuId: item.skuId,
          reserved: { gte: item.quantity },
        },
        data: {
          stock: { increment: item.quantity },
          reserved: { decrement: item.quantity },
        },
      });
      if (result.count !== 1) {
        throw new AppError(ErrorCode.CONFLICT, `SKU ${item.skuId} 预占库存异常`, 409);
      }
    }
  }

  async setStock(
    tx: Prisma.TransactionClient,
    storeId: string,
    skuId: string,
    stock: number,
  ): Promise<{ stock: number; reserved: number }> {
    if (!Number.isInteger(stock) || stock < 0) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '可售库存必须是非负整数', 400);
    }

    const sku = await tx.sku.findFirst({ where: { id: skuId, deletedAt: null } });
    if (!sku) {
      throw new AppError(ErrorCode.NOT_FOUND, 'SKU 不存在', 404);
    }
    const store = await tx.store.findFirst({ where: { id: storeId, deletedAt: null } });
    if (!store) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }

    const inventory = await tx.inventory.findUnique({
      where: { storeId_skuId: { storeId, skuId } },
    });
    if (!inventory) {
      return tx.inventory.create({
        data: { storeId, skuId, stock, reserved: 0 },
        select: { stock: true, reserved: true },
      });
    }
    if (stock < inventory.reserved) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '可售库存不能小于已预占库存', 400);
    }
    return tx.inventory.update({
      where: { storeId_skuId: { storeId, skuId } },
      data: { stock },
      select: { stock: true, reserved: true },
    });
  }

  async updateStock(
    storeId: string,
    skuId: string,
    stock: number,
  ): Promise<{ stock: number; reserved: number }> {
    const result = await this.prisma.$transaction((tx) => this.setStock(tx, storeId, skuId, stock));
    await this.cache?.invalidate(CACHE_NAMESPACES.catalog);
    return result;
  }
}
