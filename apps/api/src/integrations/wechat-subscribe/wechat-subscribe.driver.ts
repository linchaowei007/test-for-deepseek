import { createHash } from 'node:crypto';
import { AppError, ErrorCode } from '@supermarket/shared';
import { StoreClock } from '../../stores/store-clock';
import type {
  WechatSubscribeDriver,
  WechatSubscribeSendInput,
  WechatSubscribeSendResult,
} from './wechat-subscribe.types';

export const WECHAT_SUBSCRIBE_DRIVER = Symbol('WECHAT_SUBSCRIBE_DRIVER');
export const WECHAT_SUBSCRIBE_MOCK_PROVIDER = 'WECHAT_SUBSCRIBE_MOCK';

export class MockWechatSubscribeDriver implements WechatSubscribeDriver {
  readonly provider = WECHAT_SUBSCRIBE_MOCK_PROVIDER;

  constructor(private readonly clock: StoreClock = new StoreClock()) {}

  isMockEnabled(): boolean {
    return process.env.WECHAT_SUBSCRIBE_MOCK === 'true';
  }

  async send(input: WechatSubscribeSendInput): Promise<WechatSubscribeSendResult> {
    if (!this.isMockEnabled()) {
      throw new AppError(ErrorCode.WECHAT_SUBSCRIBE_FAILED, '微信订阅消息服务未配置', 501);
    }
    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          openid: input.openid,
          templateId: input.templateId,
          page: input.page,
          data: input.data,
        }),
      )
      .digest('hex')
      .slice(0, 16);
    return {
      provider: this.provider,
      messageId: `mock-subscribe-${digest}`,
      sentAt: this.clock.now(),
    };
  }
}
