import {
  AppError,
  ErrorCode,
  calculateWeightPriceCents,
  type PricingMode,
} from '@supermarket/shared';

export interface QuoteItemInput {
  skuId: string;
  quantity: number;
  estimatedWeightGrams?: number;
}

export interface PricedSku {
  id: string;
  name: string;
  priceCents: number;
  pricingMode: PricingMode;
  productName: string;
  productImageUrl?: string | null;
}

export interface QuoteLine {
  skuId: string;
  productName: string;
  skuName: string;
  productImageUrl: string | null;
  unitPriceCents: number;
  pricingMode: PricingMode;
  estimatedWeightGrams: number | null;
  quantity: number;
  subtotalCents: number;
}

export interface QuoteResult {
  lines: QuoteLine[];
  totalCents: number;
}

const MAX_WEIGHT_GRAMS = 100_000;

export function normalizeItems(items: QuoteItemInput[]): QuoteItemInput[] {
  const quantities = new Map<string, number>();
  const estimatedWeights = new Map<string, number>();
  for (const item of items) {
    quantities.set(item.skuId, (quantities.get(item.skuId) ?? 0) + item.quantity);
    if (item.estimatedWeightGrams !== undefined) {
      estimatedWeights.set(
        item.skuId,
        (estimatedWeights.get(item.skuId) ?? 0) + item.estimatedWeightGrams,
      );
    }
  }
  return [...quantities.entries()]
    .map(([skuId, quantity]) => {
      const estimatedWeightGrams = estimatedWeights.get(skuId);
      return estimatedWeightGrams === undefined
        ? { skuId, quantity }
        : { skuId, quantity, estimatedWeightGrams };
    })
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

    const base = {
      skuId: sku.id,
      productName: sku.productName,
      skuName: sku.name,
      productImageUrl: sku.productImageUrl ?? null,
      unitPriceCents: sku.priceCents,
      pricingMode: sku.pricingMode,
      quantity: item.quantity,
    };

    if (sku.pricingMode === 'WEIGHT') {
      if (item.quantity !== 1) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          '称重商品每次仅支持选择 1 份，请通过预估重量调整',
          400,
        );
      }
      const estimatedWeightGrams = item.estimatedWeightGrams;
      if (
        !Number.isSafeInteger(estimatedWeightGrams) ||
        (estimatedWeightGrams ?? 0) < 1 ||
        (estimatedWeightGrams ?? 0) > MAX_WEIGHT_GRAMS
      ) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          '称重商品必须填写有效的预估重量（1-100000 克）',
          400,
        );
      }
      const subtotalCents = calculateWeightPriceCents(sku.priceCents, estimatedWeightGrams!);
      if (!Number.isSafeInteger(subtotalCents)) {
        throw new AppError(ErrorCode.VALIDATION_ERROR, '订单金额超出范围', 400);
      }
      return {
        ...base,
        estimatedWeightGrams: estimatedWeightGrams!,
        subtotalCents,
      };
    }

    if (item.estimatedWeightGrams !== undefined) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '计件商品不支持填写预估重量', 400);
    }
    const subtotalCents = sku.priceCents * item.quantity;
    if (!Number.isSafeInteger(subtotalCents)) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, '订单金额超出范围', 400);
    }
    return {
      ...base,
      estimatedWeightGrams: null,
      subtotalCents,
    };
  });

  const totalCents = lines.reduce((sum, line) => sum + line.subtotalCents, 0);
  if (!Number.isSafeInteger(totalCents)) {
    throw new AppError(ErrorCode.VALIDATION_ERROR, '订单金额超出范围', 400);
  }

  return { lines, totalCents };
}
