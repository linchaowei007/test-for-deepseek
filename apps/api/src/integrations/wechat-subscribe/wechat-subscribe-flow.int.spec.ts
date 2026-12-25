import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { OrderStatus, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PricingService } from '../../cart/pricing.service';
import { CouponService } from '../../coupons/coupon.service';
import { InventoryService } from '../../inventory/inventory.service';
import { CloudPrintService } from '../cloud-print/cloud-print.service';
import { DeliveryService } from '../delivery/delivery.service';
import { LocalStorageDriver } from '../storage/local-storage.driver';
import { StorageService } from '../storage/storage.service';
import { WechatPayService } from '../wechat-pay/wechat-pay.service';
import { OrdersService } from '../../orders/orders.service';
import { PaymentsService } from '../../payments/payments.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RateLimitService } from '../../redis/rate-limit.service';
import { RedisService } from '../../redis/redis.service';
import { RefundService } from '../../refunds/refunds.service';
import { StoreClock } from '../../stores/store-clock';
import { MockWechatSubscribeDriver } from './wechat-subscribe.driver';
import { WechatSubscribeService } from './wechat-subscribe.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../../.env')]) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const prisma = new PrismaClient();
const prismaService = prisma as unknown as PrismaService;
const redisService = new RedisService();
const rateLimitService = new RateLimitService(redisService);
const inventoryService = new InventoryService(prismaService);
const couponService = new CouponService(prismaService);
const storageService = new StorageService(new LocalStorageDriver());
const pricingService = new PricingService(prismaService, couponService, storageService);
const clock = new StoreClock();
const subscribeDriver = new MockWechatSubscribeDriver(clock);
const wechatSubscribeService = new WechatSubscribeService(prismaService, clock, subscribeDriver);
const ordersService = new OrdersService(
  prismaService,
  pricingService,
  inventoryService,
  couponService,
  storageService,
  clock,
  rateLimitService,
  undefined,
  new CloudPrintService(clock),
  new DeliveryService(clock),
  wechatSubscribeService,
);
const wechatPayService = new WechatPayService();
const refundService = new RefundService(
  prismaService,
  wechatPayService,
  storageService,
  rateLimitService,
  undefined,
  wechatSubscribeService,
);
const paymentsService = new PaymentsService(
  prismaService,
  wechatPayService,
  couponService,
  refundService,
  rateLimitService,
  wechatSubscribeService,
);

let storeId = '';
let productId = '';
let skuId = '';
let customerId = '';
let uploadDir = '';
const orderIds: string[] = [];
const originalPayMock = process.env.WECHAT_PAY_MOCK;
const originalSubscribeMock = process.env.WECHAT_SUBSCRIBE_MOCK;

const address = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

beforeAll(async () => {
  process.env.WECHAT_PAY_MOCK = 'true';
  process.env.WECHAT_SUBSCRIBE_MOCK = 'true';
  uploadDir = await mkdtemp(join(tmpdir(), 'supermarket-subscribe-flow-'));

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `订阅消息测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const product = await prisma.product.create({
    data: { name: `订阅消息测试商品-${suffix}` },
  });
  productId = product.id;
  const sku = await prisma.sku.create({
    data: { productId, name: '标准规格', priceCents: 150 },
  });
  skuId = sku.id;
  await prisma.inventory.create({ data: { storeId, skuId, stock: 50, reserved: 0 } });

  const customer = await prisma.customer.create({
    data: { nickname: `订阅消息测试用户-${suffix}`, openid: `openid-${suffix}` },
  });
  customerId = customer.id;
});

afterAll(async () => {
  if (orderIds.length > 0) {
    await prisma.wechatSubscribeMessage.deleteMany({
      where: { orderId: { in: orderIds } },
    });
    await prisma.refundOrder.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.supplementCharge.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (customerId) {
    await prisma.customer.deleteMany({ where: { id: customerId } });
  }
  if (storeId) {
    await prisma.inventory.deleteMany({ where: { storeId } });
  }
  if (skuId) {
    await prisma.sku.deleteMany({ where: { id: skuId } });
  }
  if (productId) {
    await prisma.product.deleteMany({ where: { id: productId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  if (uploadDir) {
    await rm(uploadDir, { recursive: true, force: true });
  }
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
  if (originalPayMock === undefined) {
    delete process.env.WECHAT_PAY_MOCK;
  } else {
    process.env.WECHAT_PAY_MOCK = originalPayMock;
  }
  if (originalSubscribeMock === undefined) {
    delete process.env.WECHAT_SUBSCRIBE_MOCK;
  } else {
    process.env.WECHAT_SUBSCRIBE_MOCK = originalSubscribeMock;
  }
});

async function createPendingOrder(suffix: string) {
  const order = await ordersService.createOrder(customerId, `subscribe-${Date.now()}-${suffix}`, {
    storeId,
    items: [{ skuId, quantity: 2 }],
    address,
  });
  orderIds.push(order.id);
  return order;
}

describe('Wechat subscribe notifications across order lifecycle (integration)', () => {
  it('sends payment, delivery and automatic completion notices and exposes them on order detail', async () => {
    const order = await createPendingOrder('lifecycle');

    const paid = await paymentsService.mockPay(customerId, order.id);
    expect(paid.idempotent).toBe(false);
    await paymentsService.mockPay(customerId, order.id);

    const afterPay = await ordersService.getOrder(customerId, order.id);
    const paymentMessages = afterPay.subscribeMessages.filter(
      (message) => message.template === 'PAYMENT_SUCCESS',
    );
    expect(paymentMessages).toHaveLength(1);
    expect(paymentMessages[0]).toMatchObject({
      orderId: order.id,
      customerId,
      templateId: 'MOCK_TPL_PAYMENT_SUCCESS',
      title: '支付成功通知',
      status: 'SENT',
      provider: 'WECHAT_SUBSCRIBE_MOCK',
      openid: expect.stringMatching(/^openid-/),
      idempotencyKey: `PAYMENT_SUCCESS:${order.id}`,
    });
    expect(paymentMessages[0]?.content).toContain(order.orderNo);
    expect(paymentMessages[0]?.content).toContain('¥3.00');
    expect(paymentMessages[0]?.providerMessageId).toMatch(/^mock-subscribe-[0-9a-f]{16}$/);

    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    const delivering = await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
    expect(delivering.subscribeMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          template: 'DELIVERY_SHIPPED',
          status: 'SENT',
          content: expect.stringContaining(delivering.waybillNo ?? ''),
        }),
      ]),
    );
    const afterShip = await ordersService.getOrder(customerId, order.id);
    const shipMessages = afterShip.subscribeMessages.filter(
      (message) => message.template === 'DELIVERY_SHIPPED',
    );
    expect(shipMessages).toHaveLength(1);
    expect(shipMessages[0]).toMatchObject({
      status: 'SENT',
      title: '发货通知',
      idempotencyKey: `DELIVERY_SHIPPED:${order.id}`,
    });
    expect(shipMessages[0]?.content).toContain(delivering.waybillNo ?? '');
    expect(shipMessages[0]?.content).toContain(delivering.courierName ?? '');
    expect(shipMessages[0]?.content).toContain(delivering.courierPhone ?? '');

    const deliveringAt = delivering.deliveryRequestedAt;
    expect(deliveringAt).toBeInstanceOf(Date);
    const autoCompleted = await ordersService.autoCompleteOrder(
      order.id,
      new Date((deliveringAt as Date).getTime() + 60_000),
      60_000,
    );
    expect(autoCompleted?.status).toBe(OrderStatus.COMPLETED);
    expect(autoCompleted?.subscribeMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          template: 'ORDER_AUTO_COMPLETED',
          status: 'SENT',
        }),
      ]),
    );

    const afterComplete = await ordersService.getOrder(customerId, order.id);
    const autoMessages = afterComplete.subscribeMessages.filter(
      (message) => message.template === 'ORDER_AUTO_COMPLETED',
    );
    expect(autoMessages).toHaveLength(1);
    expect(autoMessages[0]).toMatchObject({
      status: 'SENT',
      title: '自动确认收货通知',
      idempotencyKey: `ORDER_AUTO_COMPLETED:${order.id}`,
    });
    expect(autoMessages[0]?.content).toContain(order.orderNo);
    expect(afterComplete.subscribeMessages.map((message) => message.template).sort()).toEqual([
      'DELIVERY_SHIPPED',
      'ORDER_AUTO_COMPLETED',
      'PAYMENT_SUCCESS',
    ]);
  });

  it('sends a refund completed notice once for a cancel-and-refund flow', async () => {
    const order = await createPendingOrder('refund');
    await paymentsService.mockPay(customerId, order.id);

    const refund = await refundService.requestCustomerRefund(customerId, order.id, {
      cancelAndRefund: true,
      reason: '不想要了',
    });
    expect(refund.status).toBe('SUCCESS');
    await refundService.approveRefund(refund.id);

    const detail = await ordersService.getOrder(customerId, order.id);
    expect(detail.status).toBe(OrderStatus.REFUNDED);
    const refundMessages = detail.subscribeMessages.filter(
      (message) => message.template === 'REFUND_COMPLETED',
    );
    expect(refundMessages).toHaveLength(1);
    expect(refundMessages[0]).toMatchObject({
      status: 'SENT',
      title: '退款完成通知',
      idempotencyKey: `REFUND_COMPLETED:${refund.refundNo}`,
    });
    expect(refundMessages[0]?.content).toContain(refund.refundNo);
    expect(refundMessages[0]?.content).toContain('¥3.00');
  });
});
