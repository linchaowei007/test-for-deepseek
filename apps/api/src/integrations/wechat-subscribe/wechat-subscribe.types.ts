export type WechatSubscribeTemplateKey =
  | 'PAYMENT_SUCCESS'
  | 'DELIVERY_SHIPPED'
  | 'ORDER_AUTO_COMPLETED'
  | 'REFUND_COMPLETED';

export type WechatSubscribeTemplateData = Record<string, { value: string }>;

export interface WechatSubscribeSendInput {
  openid: string | null;
  templateId: string;
  page: string;
  data: WechatSubscribeTemplateData;
}

export interface WechatSubscribeSendResult {
  provider: string;
  messageId: string;
  sentAt: Date;
}

export interface WechatSubscribeDriver {
  readonly provider: string;
  send(input: WechatSubscribeSendInput): Promise<WechatSubscribeSendResult>;
}
