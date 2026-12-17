import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { getDevSecret } from '../../common/secrets';

export interface WechatMockCallbackPayload {
  orderNo: string;
  transactionId: string;
  amountCents: number;
}

export interface WechatRefundCallbackPayload {
  refundNo: string;
  providerRefundNo: string;
  amountCents: number;
  status: 'SUCCESS' | 'FAILED';
}

export interface WechatRefundRequest {
  refundNo: string;
  amountCents: number;
  reason?: string | null;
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
    return this.safeCompare(signature, this.computeMockSignature(payload));
  }

  computeMockRefundSignature(payload: WechatRefundCallbackPayload): string {
    return createHmac('sha256', this.mockSecret)
      .update(
        `${payload.refundNo}|${payload.providerRefundNo}|${payload.amountCents}|${payload.status}`,
      )
      .digest('hex');
  }

  verifyRefundCallbackSignature(
    payload: WechatRefundCallbackPayload,
    signature?: string,
  ): boolean {
    if (!this.isMockEnabled() || !signature) {
      return false;
    }
    return this.safeCompare(signature, this.computeMockRefundSignature(payload));
  }

  /**
   * 本地 Mock 退款：返回带签名的成功回调载荷，由 RefundService 走同一回调入口落库。
   */
  requestRefund(input: WechatRefundRequest): {
    payload: WechatRefundCallbackPayload;
    signature: string;
  } {
    if (!this.isMockEnabled()) {
      throw new AppError(ErrorCode.PAYMENT_FAILED, '微信退款接口未配置', 501);
    }
    const payload: WechatRefundCallbackPayload = {
      refundNo: input.refundNo,
      providerRefundNo: `mock-refund-${input.refundNo}`,
      amountCents: input.amountCents,
      status: 'SUCCESS',
    };
    return { payload, signature: this.computeMockRefundSignature(payload) };
  }

  private safeCompare(actual: string, expected: string): boolean {
    const actualBuffer = Buffer.from(actual);
    const expectedBuffer = Buffer.from(expected);
    return (
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer)
    );
  }
}
