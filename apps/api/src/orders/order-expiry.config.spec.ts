import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORDER_AUTO_COMPLETE_HOURS,
  DEFAULT_ORDER_PAYMENT_TIMEOUT_MINUTES,
  getOrderAutoCompleteMs,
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

describe('order auto complete config', () => {
  it('defaults to 24 hours when ORDER_AUTO_COMPLETE_HOURS is absent', () => {
    expect(getOrderAutoCompleteMs({})).toBe(DEFAULT_ORDER_AUTO_COMPLETE_HOURS * 60 * 60 * 1000);
  });

  it('uses ORDER_AUTO_COMPLETE_HOURS when configured', () => {
    expect(getOrderAutoCompleteMs({ ORDER_AUTO_COMPLETE_HOURS: '6' })).toBe(6 * 60 * 60 * 1000);
  });

  it('supports fractional hours', () => {
    expect(getOrderAutoCompleteMs({ ORDER_AUTO_COMPLETE_HOURS: '0.5' })).toBe(30 * 60 * 1000);
  });

  it('disables auto completion when ORDER_AUTO_COMPLETE_HOURS is 0', () => {
    expect(getOrderAutoCompleteMs({ ORDER_AUTO_COMPLETE_HOURS: '0' })).toBeNull();
  });

  it.each(['', '-5', 'abc', 'NaN', 'Infinity'])(
    'falls back to the default for invalid value %j',
    (value) => {
      expect(getOrderAutoCompleteMs({ ORDER_AUTO_COMPLETE_HOURS: value })).toBe(
        DEFAULT_ORDER_AUTO_COMPLETE_HOURS * 60 * 60 * 1000,
      );
    },
  );
});
