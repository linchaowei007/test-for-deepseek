import { describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import { buildQuoteLines, normalizeItems, type PricedSku } from './pricing';

const skus: PricedSku[] = [
  {
    id: 'sku-a',
    name: '550ml/瓶',
    priceCents: 200,
    pricingMode: 'PIECE',
    productName: '农夫山泉 550ml',
  },
  {
    id: 'sku-b',
    name: '盒装 250g',
    priceCents: 1990,
    pricingMode: 'PIECE',
    productName: '本地草莓',
  },
  {
    id: 'sku-w',
    name: '散装称重',
    priceCents: 599,
    pricingMode: 'WEIGHT',
    productName: '红富士苹果',
  },
];

describe('normalizeItems', () => {
  it('merges duplicated skus and sorts by skuId', () => {
    expect(
      normalizeItems([
        { skuId: 'sku-b', quantity: 1 },
        { skuId: 'sku-a', quantity: 2 },
        { skuId: 'sku-b', quantity: 3 },
      ]),
    ).toEqual([
      { skuId: 'sku-a', quantity: 2 },
      { skuId: 'sku-b', quantity: 4 },
    ]);
  });
});

describe('buildQuoteLines', () => {
  it('calculates integer-cent subtotals and total', () => {
    const result = buildQuoteLines(skus, [
      { skuId: 'sku-a', quantity: 3 },
      { skuId: 'sku-b', quantity: 2 },
      { skuId: 'sku-a', quantity: 1 },
    ]);

    expect(result.lines).toEqual([
      {
        skuId: 'sku-a',
        productName: '农夫山泉 550ml',
        skuName: '550ml/瓶',
        productImageUrl: null,
        unitPriceCents: 200,
        pricingMode: 'PIECE',
        estimatedWeightGrams: null,
        quantity: 4,
        subtotalCents: 800,
      },
      {
        skuId: 'sku-b',
        productName: '本地草莓',
        skuName: '盒装 250g',
        productImageUrl: null,
        unitPriceCents: 1990,
        pricingMode: 'PIECE',
        estimatedWeightGrams: null,
        quantity: 2,
        subtotalCents: 3980,
      },
    ]);
    expect(result.totalCents).toBe(4780);
    expect(Number.isInteger(result.totalCents)).toBe(true);
  });

  it('prices weighed skus by estimated grams with integer cents', () => {
    const result = buildQuoteLines(skus, [
      { skuId: 'sku-w', quantity: 1, estimatedWeightGrams: 650 },
      { skuId: 'sku-a', quantity: 1 },
    ]);

    expect(result.lines).toEqual([
      {
        skuId: 'sku-a',
        productName: '农夫山泉 550ml',
        skuName: '550ml/瓶',
        productImageUrl: null,
        unitPriceCents: 200,
        pricingMode: 'PIECE',
        estimatedWeightGrams: null,
        quantity: 1,
        subtotalCents: 200,
      },
      {
        skuId: 'sku-w',
        productName: '红富士苹果',
        skuName: '散装称重',
        productImageUrl: null,
        unitPriceCents: 599,
        pricingMode: 'WEIGHT',
        estimatedWeightGrams: 650,
        quantity: 1,
        subtotalCents: 779,
      },
    ]);
    expect(result.totalCents).toBe(979);
    expect(result.lines.every((line) => Number.isInteger(line.subtotalCents))).toBe(true);
  });

  it('rejects weighed skus without estimated weight or with quantity above one', () => {
    expect(() => buildQuoteLines(skus, [{ skuId: 'sku-w', quantity: 1 }])).toThrowError(AppError);
    expect(() =>
      buildQuoteLines(skus, [{ skuId: 'sku-w', quantity: 2, estimatedWeightGrams: 500 }]),
    ).toThrowError(AppError);
    expect(() =>
      buildQuoteLines(skus, [{ skuId: 'sku-a', quantity: 1, estimatedWeightGrams: 500 }]),
    ).toThrowError(AppError);
  });

  it('rejects skus that are missing or not on sale', () => {
    expect(() => buildQuoteLines(skus, [{ skuId: 'sku-missing', quantity: 1 }])).toThrowError(
      AppError,
    );
    try {
      buildQuoteLines(skus, [{ skuId: 'sku-missing', quantity: 1 }]);
    } catch (error) {
      expect((error as AppError).code).toBe('PRODUCT_UNAVAILABLE');
    }
  });

  it('rejects totals that exceed safe integer range', () => {
    const hugeSku: PricedSku = {
      id: 'sku-huge',
      name: '超大额商品',
      priceCents: Number.MAX_SAFE_INTEGER,
      pricingMode: 'PIECE',
      productName: '测试商品',
    };
    try {
      buildQuoteLines([hugeSku], [{ skuId: 'sku-huge', quantity: 2 }]);
      expect.unreachable('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('VALIDATION_ERROR');
    }
  });
});
