import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WECHAT_SUBSCRIBE_MAX_ATTEMPTS,
  DEFAULT_WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS,
  DEFAULT_WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS,
  WECHAT_SUBSCRIBE_MAX_RETRY_DELAY_MS,
  computeWechatSubscribeNextAttemptAt,
  getWechatSubscribeMaxAttempts,
  getWechatSubscribeRetryDelayMs,
  getWechatSubscribeRetryIntervalMs,
} from './wechat-subscribe.config';

describe('wechat subscribe retry config', () => {
  it('uses defaults when retry configuration is absent', () => {
    expect(getWechatSubscribeMaxAttempts({})).toBe(DEFAULT_WECHAT_SUBSCRIBE_MAX_ATTEMPTS);
    expect(getWechatSubscribeRetryDelayMs({})).toBe(
      DEFAULT_WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS * 1000,
    );
    expect(getWechatSubscribeRetryIntervalMs({})).toBe(
      DEFAULT_WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS * 1000,
    );
  });

  it('reads positive integer max attempts and falls back for invalid values', () => {
    expect(getWechatSubscribeMaxAttempts({ WECHAT_SUBSCRIBE_MAX_ATTEMPTS: '5' })).toBe(5);
    for (const value of ['', '0', '-1', '2.5', 'abc', 'NaN']) {
      expect(getWechatSubscribeMaxAttempts({ WECHAT_SUBSCRIBE_MAX_ATTEMPTS: value })).toBe(
        DEFAULT_WECHAT_SUBSCRIBE_MAX_ATTEMPTS,
      );
    }
  });

  it('supports zero retry delay and falls back for invalid values', () => {
    expect(getWechatSubscribeRetryDelayMs({ WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS: '0' })).toBe(0);
    expect(getWechatSubscribeRetryDelayMs({ WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS: '2.5' })).toBe(
      2500,
    );
    for (const value of ['', '-1', 'abc', 'NaN']) {
      expect(getWechatSubscribeRetryDelayMs({ WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS: value })).toBe(
        DEFAULT_WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS * 1000,
      );
    }
  });

  it('disables polling when retry interval is zero', () => {
    expect(getWechatSubscribeRetryIntervalMs({ WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS: '0' })).toBeNull();
    expect(
      getWechatSubscribeRetryIntervalMs({ WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS: '5' }),
    ).toBe(5000);
    expect(
      getWechatSubscribeRetryIntervalMs({ WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS: 'abc' }),
    ).toBe(DEFAULT_WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS * 1000);
  });

  it('applies exponential backoff with a maximum delay', () => {
    const now = new Date('2026-12-25T12:00:00.000Z');
    expect(computeWechatSubscribeNextAttemptAt(1, now, 10_000).toISOString()).toBe(
      '2026-12-25T12:00:10.000Z',
    );
    expect(computeWechatSubscribeNextAttemptAt(2, now, 10_000).toISOString()).toBe(
      '2026-12-25T12:00:20.000Z',
    );
    expect(computeWechatSubscribeNextAttemptAt(3, now, 10_000).toISOString()).toBe(
      '2026-12-25T12:00:40.000Z',
    );
    expect(computeWechatSubscribeNextAttemptAt(20, now, 10_000).getTime() - now.getTime()).toBe(
      WECHAT_SUBSCRIBE_MAX_RETRY_DELAY_MS,
    );
    expect(computeWechatSubscribeNextAttemptAt(1, now, 0)).toEqual(now);
  });
});
