const CURRENCY_SYMBOL = '¥';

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
