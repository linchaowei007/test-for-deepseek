import type { Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { CouponPreview, CouponService } from '../coupons/coupon.service';
import { StorageService } from '../integrations/storage/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildQuoteLines, normalizeItems, type QuoteItemInput, type QuoteResult } from './pricing';

type PricingDb = Pick<Prisma.TransactionClient, 'store' | 'sku'>;

export interface QuotePreviewResult extends QuoteResult {
  discountCents: number;
  payableCents: number;
  coupon: Omit<CouponPreview, 'payableCents'> | null;
}

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly couponService: CouponService,
    private readonly storageService: StorageService,
  ) {}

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
        pricingMode: true,
        product: {
          select: {
            name: true,
            images: {
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
              take: 1,
              select: { objectKey: true },
            },
          },
        },
      },
    });

    const pricedSkus = skus.map((sku) => ({
      id: sku.id,
      name: sku.name,
      priceCents: sku.priceCents,
      pricingMode: sku.pricingMode,
      productName: sku.product.name,
      productImageUrl: sku.product.images[0]
        ? this.storageService.getPublicUrl(sku.product.images[0].objectKey)
        : null,
    }));

    return buildQuoteLines(pricedSkus, normalizedItems);
  }

  async quoteForCustomer(
    customerId: string,
    storeId: string,
    items: QuoteItemInput[],
    customerCouponId?: string,
  ): Promise<QuotePreviewResult> {
    const quote = await this.quote(storeId, items);
    if (!customerCouponId) {
      return {
        ...quote,
        discountCents: 0,
        payableCents: quote.totalCents,
        coupon: null,
      };
    }

    const preview = await this.couponService.preview(customerId, customerCouponId, quote.totalCents);
    return {
      ...quote,
      discountCents: preview.discountCents,
      payableCents: preview.payableCents,
      coupon: {
        customerCouponId: preview.customerCouponId,
        couponId: preview.couponId,
        title: preview.title,
        thresholdCents: preview.thresholdCents,
        couponDiscountCents: preview.couponDiscountCents,
        discountCents: preview.discountCents,
      },
    };
  }
}
