import { afterEach, describe, expect, it } from 'vitest';
import { WechatPayService, type WechatMockCallbackPayload } from './wechat-pay.service';

const payload: WechatMockCallbackPayload = {
  orderNo: '202612170001',
  transactionId: 'mock-tx-001',
  amountCents: 4780,
};

describe('WechatPayService (mock)', () => {
  const originalMockFlag = process.env.WECHAT_PAY_MOCK;

  afterEach(() => {
    if (originalMockFlag === undefined) {
      delete process.env.WECHAT_PAY_MOCK;
    } else {
      process.env.WECHAT_PAY_MOCK = originalMockFlag;
    }
  });

  it('verifies a valid HMAC signature when mock pay is enabled', () => {
    process.env.WECHAT_PAY_MOCK = 'true';
    const service = new WechatPayService();
    const signature = service.computeMockSignature(payload);

    expect(service.verifyCallbackSignature(payload, signature)).toBe(true);
    expect(
      service.verifyCallbackSignature({ ...payload, amountCents: payload.amountCents + 1 }, signature),
    ).toBe(false);
    expect(service.verifyCallbackSignature(payload, undefined)).toBe(false);
  });

  it('rejects callbacks when mock pay is disabled', () => {
    process.env.WECHAT_PAY_MOCK = 'false';
    const service = new WechatPayService();
    const signature = service.computeMockSignature(payload);

    expect(service.verifyCallbackSignature(payload, signature)).toBe(false);
  });
});
