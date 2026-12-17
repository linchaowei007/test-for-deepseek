import { describe, expect, it } from 'vitest';
import { calculateWeightPriceCents, formatPrice } from './money';

describe('formatPrice', () => {
  it('formats integer cents as yuan with two decimals', () => {
    expect(formatPrice(0)).toBe('¥0.00');
    expect(formatPrice(5)).toBe('¥0.05');
    expect(formatPrice(100)).toBe('¥1.00');
    expect(formatPrice(1234)).toBe('¥12.34');
  });

  it('formats negative amounts', () => {
    expect(formatPrice(-1)).toBe('-¥0.01');
    expect(formatPrice(-1990)).toBe('-¥19.90');
  });

  it('supports a custom symbol', () => {
    expect(formatPrice(2500, '')).toBe('25.00');
    expect(formatPrice(2500, 'RMB ')).toBe('RMB 25.00');
  });

  it('rejects non-integer cents', () => {
    expect(() => formatPrice(12.34)).toThrow(TypeError);
    expect(() => formatPrice(Number.NaN)).toThrow(TypeError);
  });
});

describe('calculateWeightPriceCents', () => {
  it('calculates integer-cent amounts from price per 500g and grams', () => {
    expect(calculateWeightPriceCents(599, 500)).toBe(599);
    expect(calculateWeightPriceCents(599, 400)).toBe(479);
    expect(calculateWeightPriceCents(599, 650)).toBe(779);
    expect(calculateWeightPriceCents(199, 1)).toBe(0);
    expect(Number.isInteger(calculateWeightPriceCents(599, 333))).toBe(true);
  });

  it('rejects invalid price or weight inputs', () => {
    expect(() => calculateWeightPriceCents(-1, 500)).toThrow(TypeError);
    expect(() => calculateWeightPriceCents(100, -10)).toThrow(TypeError);
    expect(() => calculateWeightPriceCents(100, 1.5)).toThrow(TypeError);
  });
});
