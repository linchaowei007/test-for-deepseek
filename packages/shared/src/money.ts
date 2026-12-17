const CURRENCY_SYMBOL = '¥';

export const WEIGHT_PRICE_UNIT_GRAMS = 500;

/**
 * 将整数“分”格式化为展示金额，例如 1234 -> "¥12.34"。
 * 全程整数运算，避免浮点数精度问题。
 */
export function formatPrice(cents: number, symbol: string = CURRENCY_SYMBOL): string {
  if (!Number.isSafeInteger(cents)) {
    throw new TypeError('Price must be a safe integer number of cents');
  }

  const negative = cents < 0;
  const abs = Math.abs(cents);
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  const sign = negative ? '-' : '';

  return `${sign}${symbol}${yuan}.${String(fen).padStart(2, '0')}`;
}

/**
 * 称重商品按“分/500g”单价和克重计算金额，四舍五入到整数分。
 */
export function calculateWeightPriceCents(
  pricePerUnitCents: number,
  weightGrams: number,
): number {
  if (!Number.isSafeInteger(pricePerUnitCents) || pricePerUnitCents < 0) {
    throw new TypeError('Price must be a safe non-negative integer number of cents');
  }
  if (!Number.isSafeInteger(weightGrams) || weightGrams < 0) {
    throw new TypeError('Weight must be a safe non-negative integer number of grams');
  }
  const numerator = pricePerUnitCents * weightGrams;
  if (!Number.isSafeInteger(numerator)) {
    throw new TypeError('Weighted price calculation exceeds safe integer range');
  }
  return Math.round(numerator / WEIGHT_PRICE_UNIT_GRAMS);
}
