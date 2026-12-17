import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES,
  getOrderPaymentTimeoutMs,
} from './order-expiry.config';

describe('order expiry config', () => {
  it('defaults to 15 minutes when ORDER_PAYMENT_TIMEOUT_MINUTES is absent', () => {
    expect(getOrderPaymentTimeoutMs({})).toBe(
      DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES * 60_000,
    );
  });

  it('uses ORDER_PAYMENT_TIMEOUT_MINUTES when configured', () => {
    expect(getOrderPaymentTimeoutMs({ ORDER_PAYMENT_TIMEOUT_MINUTES: '30' })).toBe(
      30 * 60_000,
    );
  });

  it.each(['', '0', '-5', 'abc', 'NaN'])(
    'falls back to the default for invalid value %j',
    (value) => {
      expect(getOrderPaymentTimeoutMs({ ORDER_PAYMENT_TIMEOUT_MINUTES: value })).toBe(
        DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES * 60_000,
      );
    },
  );
});
