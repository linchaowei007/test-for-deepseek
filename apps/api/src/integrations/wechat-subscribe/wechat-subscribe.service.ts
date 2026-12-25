import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { WechatSubscribeMessage } from '@prisma/client';
import { formatPrice } from '@supermarket/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { StoreClock } from '../../stores/store-clock';
import {
  computeWechatSubscribeNextAttemptAt,
  getWechatSubscribeMaxAttempts,
  getWechatSubscribeRetryDelayMs,
} from './wechat-subscribe.config';
import {
  MockWechatSubscribeDriver,
  WECHAT_SUBSCRIBE_DRIVER,
} from './wechat-subscribe.driver';
import type {
  WechatSubscribeDriver,
  WechatSubscribeTemplateData,
  WechatSubscribeTemplateKey,
} from './wechat-subscribe.types';

export interface OrderNotificationBase {
  orderId: string;
  orderNo: string;
  customerId: string;
}

export interface PaymentSuccessNotificationInput extends OrderNotificationBase {
  amountCents: number;
  paidAt: Date;
}

export interface DeliveryShippedNotificationInput extends OrderNotificationBase {
  waybillNo: string;
  courierName: string;
  courierPhone: string;
  deliveryRequestedAt: Date;
}

export interface OrderAutoCompletedNotificationInput extends OrderNotificationBase {
  completedAt: Date;
}

export interface RefundCompletedNotificationInput extends OrderNotificationBase {
  refundNo: string;
  amountCents: number;
  refundedAt: Date;
}

interface NotificationDraft {
  orderId: string;
  customerId: string;
  template: WechatSubscribeTemplateKey;
  templateId: string;
  title: string;
  content: string;
  page: string;
  data: WechatSubscribeTemplateData;
  idempotencyKey: string;
}

function formatShanghaiDateTime(value: Date): string {
  const shanghai = new Date(value.getTime() + 8 * 60 * 60 * 1000);
  const pad = (part: number): string => String(part).padStart(2, '0');
  return `${shanghai.getUTCFullYear()}-${pad(shanghai.getUTCMonth() + 1)}-${pad(
    shanghai.getUTCDate(),
  )} ${pad(shanghai.getUTCHours())}:${pad(shanghai.getUTCMinutes())}`;
}

function templateIdFor(template: WechatSubscribeTemplateKey): string {
  const configured = process.env[`WECHAT_SUBSCRIBE_TEMPLATE_${template}`]?.trim();
  return configured || `MOCK_TPL_${template}`;
}

function orderDetailPage(orderId: string): string {
  return `/pages/order-detail/index?id=${encodeURIComponent(orderId)}`;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class WechatSubscribeService {
  private readonly logger = new Logger(WechatSubscribeService.name);
  private readonly driver: WechatSubscribeDriver;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: StoreClock = new StoreClock(),
    @Optional() @Inject(WECHAT_SUBSCRIBE_DRIVER) driver?: WechatSubscribeDriver,
  ) {
    this.driver = driver ?? new MockWechatSubscribeDriver(clock);
  }

  async notifyPaymentSuccess(
    input: PaymentSuccessNotificationInput,
  ): Promise<WechatSubscribeMessage | null> {
    const amount = formatPrice(input.amountCents);
    const time = formatShanghaiDateTime(input.paidAt);
    return this.deliver({
      orderId: input.orderId,
      customerId: input.customerId,
      template: 'PAYMENT_SUCCESS',
      templateId: templateIdFor('PAYMENT_SUCCESS'),
      title: '支付成功通知',
      content: `订单 ${input.orderNo} 支付成功，实付 ${amount}。`,
      page: orderDetailPage(input.orderId),
      data: {
        character_string1: { value: input.orderNo },
        amount2: { value: amount },
        thing3: { value: '支付成功' },
        time4: { value: time },
      },
      idempotencyKey: `PAYMENT_SUCCESS:${input.orderId}`,
    });
  }

  async notifyDeliveryShipped(
    input: DeliveryShippedNotificationInput,
  ): Promise<WechatSubscribeMessage | null> {
    const time = formatShanghaiDateTime(input.deliveryRequestedAt);
    return this.deliver({
      orderId: input.orderId,
      customerId: input.customerId,
      template: 'DELIVERY_SHIPPED',
      templateId: templateIdFor('DELIVERY_SHIPPED'),
      title: '发货通知',
      content: `订单 ${input.orderNo} 已发货，骑手 ${input.courierName}（${input.courierPhone}），运单号 ${input.waybillNo}。`,
      page: orderDetailPage(input.orderId),
      data: {
        character_string1: { value: input.orderNo },
        character_string2: { value: input.waybillNo },
        thing3: { value: input.courierName },
        phone_number4: { value: input.courierPhone },
        time5: { value: time },
      },
      idempotencyKey: `DELIVERY_SHIPPED:${input.orderId}`,
    });
  }

  async notifyOrderAutoCompleted(
    input: OrderAutoCompletedNotificationInput,
  ): Promise<WechatSubscribeMessage | null> {
    const time = formatShanghaiDateTime(input.completedAt);
    return this.deliver({
      orderId: input.orderId,
      customerId: input.customerId,
      template: 'ORDER_AUTO_COMPLETED',
      templateId: templateIdFor('ORDER_AUTO_COMPLETED'),
      title: '自动确认收货通知',
      content: `订单 ${input.orderNo} 配送超时，系统已自动确认收货。`,
      page: orderDetailPage(input.orderId),
      data: {
        character_string1: { value: input.orderNo },
        thing2: { value: '已自动确认收货' },
        time3: { value: time },
      },
      idempotencyKey: `ORDER_AUTO_COMPLETED:${input.orderId}`,
    });
  }

  async notifyRefundCompleted(
    input: RefundCompletedNotificationInput,
  ): Promise<WechatSubscribeMessage | null> {
    const amount = formatPrice(input.amountCents);
    const time = formatShanghaiDateTime(input.refundedAt);
    return this.deliver({
      orderId: input.orderId,
      customerId: input.customerId,
      template: 'REFUND_COMPLETED',
      templateId: templateIdFor('REFUND_COMPLETED'),
      title: '退款完成通知',
      content: `退款单 ${input.refundNo} 已退款 ${amount}，款项将原路退回。`,
      page: orderDetailPage(input.orderId),
      data: {
        character_string1: { value: input.refundNo },
        amount2: { value: amount },
        thing3: { value: '退款成功' },
        time4: { value: time },
      },
      idempotencyKey: `REFUND_COMPLETED:${input.refundNo}`,
    });
  }

  async retryFailedMessage(
    messageId: string,
    now: Date = this.clock.now(),
  ): Promise<WechatSubscribeMessage | null> {
    const maxAttempts = getWechatSubscribeMaxAttempts();
    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM wechat_subscribe_messages WHERE id = ${messageId} FOR UPDATE`;
      const record = await tx.wechatSubscribeMessage.findUnique({
        where: { id: messageId },
        include: { customer: { select: { openid: true } } },
      });
      if (!record || record.status !== 'FAILED' || record.attempts >= maxAttempts) {
        return null;
      }
      return tx.wechatSubscribeMessage.update({
        where: { id: record.id },
        data: {
          status: 'PENDING',
          attempts: { increment: 1 },
          lastAttemptAt: now,
          nextAttemptAt: null,
          errorMessage: null,
          openid: record.openid ?? record.customer.openid,
          provider: this.driver.provider,
        },
      });
    });
    if (!claimed) {
      return null;
    }

    try {
      const sent = await this.driver.send({
        openid: claimed.openid,
        templateId: claimed.templateId,
        page: claimed.page ?? orderDetailPage(claimed.orderId),
        data: claimed.data as unknown as WechatSubscribeTemplateData,
      });
      const saved = await this.prisma.wechatSubscribeMessage.update({
        where: { id: claimed.id },
        data: {
          status: 'SENT',
          provider: sent.provider,
          providerMessageId: sent.messageId,
          sentAt: sent.sentAt,
          errorMessage: null,
          nextAttemptAt: null,
        },
      });
      this.logger.log(
        `订阅消息重试成功 ${claimed.template} -> ${claimed.orderId} (${sent.provider}:${sent.messageId})`,
      );
      return saved;
    } catch (error) {
      const errorMessage = errorMessageOf(error);
      const retryDelayMs = getWechatSubscribeRetryDelayMs();
      const nextAttemptAt =
        claimed.attempts >= maxAttempts
          ? null
          : computeWechatSubscribeNextAttemptAt(claimed.attempts, now, retryDelayMs);
      this.logger.warn(`订阅消息重试失败(${claimed.idempotencyKey})：${errorMessage}`);
      return this.prisma.wechatSubscribeMessage.update({
        where: { id: claimed.id },
        data: {
          status: 'FAILED',
          provider: this.driver.provider,
          errorMessage,
          nextAttemptAt,
        },
      });
    }
  }

  private async deliver(draft: NotificationDraft): Promise<WechatSubscribeMessage | null> {
    try {
      return await this.deliverUnsafe(draft);
    } catch (error) {
      this.logger.error(`订阅消息处理失败(${draft.idempotencyKey})：${errorMessageOf(error)}`);
      return null;
    }
  }

  private async deliverUnsafe(draft: NotificationDraft): Promise<WechatSubscribeMessage | null> {
    const existing = await this.prisma.wechatSubscribeMessage.findUnique({
      where: { idempotencyKey: draft.idempotencyKey },
    });
    if (existing) {
      return existing;
    }

    const customer = await this.prisma.customer.findUnique({
      where: { id: draft.customerId },
      select: { openid: true },
    });
    if (!customer) {
      this.logger.warn(`订阅消息跳过：顾客 ${draft.customerId} 不存在`);
      return null;
    }

    let record;
    try {
      record = await this.prisma.wechatSubscribeMessage.create({
        data: {
          orderId: draft.orderId,
          customerId: draft.customerId,
          template: draft.template,
          templateId: draft.templateId,
          title: draft.title,
          content: draft.content,
          page: draft.page,
          data: draft.data,
          status: 'PENDING',
          provider: this.driver.provider,
          openid: customer.openid,
          idempotencyKey: draft.idempotencyKey,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return this.prisma.wechatSubscribeMessage.findUnique({
          where: { idempotencyKey: draft.idempotencyKey },
        });
      }
      this.logger.error(
        `订阅消息记录创建失败(${draft.idempotencyKey})：${errorMessageOf(error)}`,
      );
      return null;
    }

    const attemptedAt = this.clock.now();
    try {
      const sent = await this.driver.send({
        openid: customer.openid,
        templateId: draft.templateId,
        page: draft.page,
        data: draft.data,
      });
      const saved = await this.prisma.wechatSubscribeMessage.update({
        where: { id: record.id },
        data: {
          status: 'SENT',
          provider: sent.provider,
          providerMessageId: sent.messageId,
          sentAt: sent.sentAt,
          errorMessage: null,
          attempts: { increment: 1 },
          lastAttemptAt: attemptedAt,
          nextAttemptAt: null,
        },
      });
      this.logger.log(
        `订阅消息已发送 ${draft.template} -> ${draft.orderId} (${sent.provider}:${sent.messageId})`,
      );
      return saved;
    } catch (error) {
      const errorMessage = errorMessageOf(error);
      const maxAttempts = getWechatSubscribeMaxAttempts();
      const retryDelayMs = getWechatSubscribeRetryDelayMs();
      const attemptsAfterFailure = record.attempts + 1;
      const nextAttemptAt =
        attemptsAfterFailure >= maxAttempts
          ? null
          : computeWechatSubscribeNextAttemptAt(
              attemptsAfterFailure,
              attemptedAt,
              retryDelayMs,
            );
      this.logger.warn(`订阅消息发送失败(${draft.idempotencyKey})：${errorMessage}`);
      try {
        return await this.prisma.wechatSubscribeMessage.update({
          where: { id: record.id },
          data: {
            status: 'FAILED',
            provider: this.driver.provider,
            errorMessage,
            attempts: { increment: 1 },
            lastAttemptAt: attemptedAt,
            nextAttemptAt,
          },
        });
      } catch (updateError) {
        this.logger.error(
          `订阅消息失败状态写入失败(${draft.idempotencyKey})：${errorMessageOf(updateError)}`,
        );
        return record;
      }
    }
  }
}
