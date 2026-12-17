import { AppError, ErrorCode } from '@supermarket/shared';

export interface QuoteItemInput {
  skuId: string;
  quantity: number;
}

export interface PricedSku {
  id: string;
  name: string;
  priceCents: number;
  productName: string;
}

export interface QuoteLine {
  skuId: string;
  productName: string;
  skuName: string;
  unitPriceCents: number;
  quantity: number;
  subtotalCents: number;
}

export interface QuoteResult {
  lines: QuoteLine[];
  totalCents: number;
}

export function normalizeItems(items: QuoteItemInput[]): QuoteItemInput[] {
  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.skuId, (quantities.get(item.skuId) ?? 0) + item.quantity);
  }
  return [...quantities.entries()]
    .map(([skuId, quantity]) => ({ skuId, quantity }))
    .sort((a, b) => a.skuId.localeCompare(b.skuId));
}

export function buildQuoteLines(skus: PricedSku[], items: QuoteItemInput[]): QuoteResult {
  const normalizedItems = normalizeItems(items);
  const skuById = new Map(skus.map((sku) => [sku.id, sku]));

  const lines: QuoteLine[] = normalizedItems.map((item) => {
    const sku = skuById.get(item.skuId);
    if (!sku) {
      throw new AppError(ErrorCode.PRODUCT_UNAVAILABLE, `商品不存在或已下架: ${item.skuId}`, 400);
    }
    if (!Number.isSafeInteger(sku.priceCents) || sku.priceCents < 0) {
      throw new AppError(ErrorCode.INTERNAL_ERROR, '商品价格数据异常', 500);
    }
    const subtotalCents = sku.priceCents * item.quantity;
    if (!Number.isSafeInteger(subtotalCents)) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '订单金额超出范围', 400);
    }
    return {
      skuId: sku.id,
      productName: sku.productName,
      skuName: sku.name,
      unitPriceCents: sku.priceCents,
      quantity: item.quantity,
      subtotalCents,
    };
  });

  const totalCents = lines.reduce((sum, line) => sum + line.subtotalCents, 0);
  if (!Number.isSafeInteger(totalCents)) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '订单金额超出范围', 400);
  }

  return { lines, totalCents };
}
