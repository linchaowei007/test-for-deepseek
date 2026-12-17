import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { getDevSecret } from '../../common/secrets';

export interface WechatMockCallbackPayload {
  orderNo: string;
  transactionId: string;
  amountCents: number;
}

@Injectable()
export class WechatPayService {
  private readonly mockSecret = getDevSecret(
    'WECHAT_PAY_MOCK_SECRET',
    'dev-wechat-pay-mock-secret',
  );

  isMockEnabled(): boolean {
    return process.env.WECHAT_PAY_MOCK === 'true';
  }

  computeMockSignature(payload: WechatMockCallbackPayload): string {
    return createHmac('sha256', this.mockSecret)
      .update(`${payload.orderNo}|${payload.transactionId}|${payload.amountCents}`)
      .digest('hex');
  }

  verifyCallbackSignature(payload: WechatMockCallbackPayload, signature?: string): boolean {
    if (!this.isMockEnabled() || !signature) {
      return false;
    }
    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(this.computeMockSignature(payload));
    return (
      signatureBuffer.length === expectedBuffer.length &&
      timingSafeEqual(signatureBuffer, expectedBuffer)
    );
  }
}
