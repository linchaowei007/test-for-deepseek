import type { Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { PrismaService } from '../prisma/prisma.service';
import { buildQuoteLines, normalizeItems, type QuoteItemInput, type QuoteResult } from './pricing';

type PricingDb = Pick<Prisma.TransactionClient, 'store' | 'sku'>;

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async quote(
    storeId: string,
    items: QuoteItemInput[],
    db: PricingDb = this.prisma,
  ): Promise<QuoteResult> {
    const store = await db.store.findFirst({
      where: { id: storeId, deletedAt: null },
      select: { id: true },
    });
    if (!store) {
      throw new AppError(ErrorCode.NOT_FOUND, '门店不存在', 404);
    }

    const normalizedItems = normalizeItems(items);
    const skuIds = normalizedItems.map((item) => item.skuId);
    const skus = await db.sku.findMany({
      where: {
        id: { in: skuIds },
        deletedAt: null,
        status: 'ON_SALE',
        product: { deletedAt: null, status: 'ON_SALE' },
      },
      select: {
        id: true,
        name: true,
        priceCents: true,
        product: { select: { name: true } },
      },
    });

    const pricedSkus = skus.map((sku) => ({
      id: sku.id,
      name: sku.name,
      priceCents: sku.priceCents,
      productName: sku.product.name,
    }));

    return buildQuoteLines(pricedSkus, normalizedItems);
  }
}
