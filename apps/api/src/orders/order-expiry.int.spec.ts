import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { OrderStatus, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { InventoryService } from '../inventory/inventory.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { PaymentsService } from '../payments/payments.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../redis/rate-limit.service';
import { RedisService } from '../redis/redis.service';
import { RefundService } from '../refunds/refunds.service';
import { OrderExpiryService } from './order-expiry.service';

for (const candidate of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../.env')]) {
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
const ordersService = new OrdersService(
  prismaService,
  pricingService,
  inventoryService,
  couponService,
  storageService,
);
const wechatPayService = new WechatPayService();
const refundService = new RefundService(
  prismaService,
  wechatPayService,
  storageService,
  rateLimitService,
);
const paymentsService = new PaymentsService(
  prismaService,
  wechatPayService,
  couponService,
  refundService,
);
const expiryService = new OrderExpiryService(prismaService, ordersService);

let storeId = '';
let productId = '';
let skuId = '';
let customerId = '';
const orderIds: string[] = [];
const couponIds: string[] = [];
let previousTimeout: string | undefined;
let previousAutoCompleteHours: string | undefined;

const address = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

beforeAll(async () => {
  previousTimeout = process.env.ORDER_PAYMENT_TIMEOUT_MINUTES;
  process.env.ORDER_PAYMENT_TIMEOUT_MINUTES = '15';
  previousAutoCompleteHours = process.env.ORDER_AUTO_COMPLETE_HOURS;
  process.env.ORDER_AUTO_COMPLETE_HOURS = '24';

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `超时取消测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const product = await prisma.product.create({
    data: { name: `超时取消测试商品-${suffix}` },
  });
  productId = product.id;

  const sku = await prisma.sku.create({
    data: { productId, name: '标准规格', priceCents: 150 },
  });
  skuId = sku.id;

  await prisma.inventory.create({
    data: { storeId, skuId, stock: 100, reserved: 0 },
  });

  const customer = await prisma.customer.create({
    data: { nickname: `超时取消测试用户-${suffix}` },
  });
  customerId = customer.id;
});

afterAll(async () => {
  if (orderIds.length > 0) {
    const refunds = await prisma.refundOrder.findMany({
      where: { orderId: { in: orderIds } },
      select: { id: true },
    });
    if (refunds.length > 0) {
      await prisma.refundEvidenceImage.deleteMany({
        where: { refundOrderId: { in: refunds.map((refund) => refund.id) } },
      });
    }
    await prisma.refundOrder.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.supplementCharge.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  await prisma.customerCoupon.deleteMany({
    where: { OR: [{ customerId }, { couponId: { in: couponIds } }] },
  });
  if (couponIds.length > 0) {
    await prisma.coupon.deleteMany({ where: { id: { in: couponIds } } });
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
  if (previousTimeout === undefined) {
    delete process.env.ORDER_PAYMENT_TIMEOUT_MINUTES;
  } else {
    process.env.ORDER_PAYMENT_TIMEOUT_MINUTES = previousTimeout;
  }
  if (previousAutoCompleteHours === undefined) {
    delete process.env.ORDER_AUTO_COMPLETE_HOURS;
  } else {
    process.env.ORDER_AUTO_COMPLETE_HOURS = previousAutoCompleteHours;
  }
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
});

describe('Order payment expiry (integration)', () => {
  async function createOrder(
    suffix: string,
    options: { quantity?: number; customerCouponId?: string } = {},
  ) {
    const order = await ordersService.createOrder(customerId, `expiry-${suffix}-${Date.now()}`, {
      storeId,
      items: [{ skuId, quantity: options.quantity ?? 1 }],
      address,
      ...(options.customerCouponId ? { customerCouponId: options.customerCouponId } : {}),
    });
    orderIds.push(order.id);
    return order;
  }

  async function createDeliveringOrder(suffix: string) {
    const order = await createOrder(suffix);
    await paymentsService.mockPay(customerId, order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
    return order;
  }

  async function withAutoCompleteHours<T>(value: string, run: () => Promise<T>): Promise<T> {
    const previous = process.env.ORDER_AUTO_COMPLETE_HOURS;
    process.env.ORDER_AUTO_COMPLETE_HOURS = value;
    try {
      return await run();
    } finally {
      if (previous === undefined) {
        delete process.env.ORDER_AUTO_COMPLETE_HOURS;
      } else {
        process.env.ORDER_AUTO_COMPLETE_HOURS = previous;
      }
    }
  }

  function hoursAgo(hours: number): Date {
    return new Date(Date.now() - hours * 60 * 60 * 1000);
  }

  async function createClaimedCoupon(title: string) {
    const now = Date.now();
    const coupon = await couponService.createCoupon({
      title,
      thresholdCents: 300,
      discountCents: 100,
      totalQuantity: 10,
      validFrom: new Date(now - 60 * 60 * 1000),
      validUntil: new Date(now + 24 * 60 * 60 * 1000),
    });
    couponIds.push(coupon.id);
    return couponService.claimCoupon(customerId, coupon.id);
  }

  function getInventory() {
    return prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
  }

  it('sets payExpireAt from ORDER_PAYMENT_TIMEOUT_MINUTES when creating an order', async () => {
    const order = await createOrder('create');

    expect(order.payExpireAt).toBeInstanceOf(Date);
    expect(order.payExpireAt.getTime()).toBeGreaterThan(Date.now());
    expect(
      Math.abs(order.payExpireAt.getTime() - order.createdAt.getTime() - 15 * 60 * 1000),
    ).toBeLessThan(10_000);

    await ordersService.cancelOrder(customerId, order.id);
  });

  it('auto-cancels an expired unpaid order and releases stock and coupon', async () => {
    const claimed = await createClaimedCoupon('超时取消券');
    const inventoryBefore = await getInventory();

    const order = await createOrder('expired', {
      quantity: 2,
      customerCouponId: claimed.id,
    });
    expect(order.discountCents).toBe(100);
    const inventoryReserved = await getInventory();
    expect(inventoryReserved.stock).toBe(inventoryBefore.stock - 2);
    expect(inventoryReserved.reserved).toBe(inventoryBefore.reserved + 2);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    ).toBe('LOCKED');

    await prisma.order.update({
      where: { id: order.id },
      data: { payExpireAt: new Date(Date.now() - 60_000) },
    });

    const expiredIds = await expiryService.expireDueOrders(new Date());
    expect(expiredIds).toContain(order.id);

    const cancelled = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    expect(cancelled.status).toBe(OrderStatus.CANCELLED);
    expect(cancelled.cancelledAt).not.toBeNull();
    expect(cancelled.statusLogs).toHaveLength(2);
    expect(cancelled.statusLogs[1]).toMatchObject({
      fromStatus: OrderStatus.PENDING_PAYMENT,
      toStatus: OrderStatus.CANCELLED,
      remark: '超时未支付自动取消',
    });

    const inventoryAfter = await getInventory();
    expect(inventoryAfter.stock).toBe(inventoryBefore.stock);
    expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved);

    const releasedCoupon = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    expect(releasedCoupon).toMatchObject({
      status: 'AVAILABLE',
      lockedOrderId: null,
      lockedAt: null,
      usedOrderId: null,
    });

    const repeatedScanIds = await expiryService.expireDueOrders(new Date());
    expect(repeatedScanIds).not.toContain(order.id);
    expect(await getInventory()).toEqual(inventoryAfter);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    ).toBe('AVAILABLE');
  });

  it('leaves orders whose payExpireAt has not passed untouched', async () => {
    const inventoryBefore = await getInventory();
    const order = await createOrder('not-yet-expired');

    const expiredIds = await expiryService.expireDueOrders(new Date());
    expect(expiredIds).not.toContain(order.id);

    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(stored.status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(stored.cancelledAt).toBeNull();
    const inventoryAfter = await getInventory();
    expect(inventoryAfter.stock).toBe(inventoryBefore.stock - 1);
    expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved + 1);

    await ordersService.cancelOrder(customerId, order.id);
  });

  it('skips paid and already-cancelled orders even when past their expiry time', async () => {
    const paidCoupon = await createClaimedCoupon('已支付跳过券');
    const paidOrder = await createOrder('paid', {
      quantity: 2,
      customerCouponId: paidCoupon.id,
    });
    await prisma.order.update({
      where: { id: paidOrder.id },
      data: { payExpireAt: new Date(Date.now() - 60_000) },
    });
    await paymentsService.mockPay(customerId, paidOrder.id);
    const inventoryAfterPay = await getInventory();

    const expiredAfterPaid = await expiryService.expireDueOrders(new Date());
    expect(expiredAfterPaid).not.toContain(paidOrder.id);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: paidOrder.id } })).status).toBe(
      OrderStatus.PAID,
    );
    expect(await getInventory()).toEqual(inventoryAfterPay);
    expect(await prisma.payment.count({ where: { orderId: paidOrder.id } })).toBe(1);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: paidCoupon.id } })).status,
    ).toBe('USED');

    const cancelCoupon = await createClaimedCoupon('已取消跳过券');
    const cancelledOrder = await createOrder('cancelled', {
      quantity: 2,
      customerCouponId: cancelCoupon.id,
    });
    await prisma.order.update({
      where: { id: cancelledOrder.id },
      data: { payExpireAt: new Date(Date.now() - 60_000) },
    });
    await ordersService.cancelOrder(customerId, cancelledOrder.id);
    const inventoryAfterCancel = await getInventory();

    const expiredAfterCancel = await expiryService.expireDueOrders(new Date());
    expect(expiredAfterCancel).not.toContain(cancelledOrder.id);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: cancelledOrder.id } })).status,
    ).toBe(OrderStatus.CANCELLED);
    expect(await getInventory()).toEqual(inventoryAfterCancel);
    expect(
      await prisma.orderStatusLog.count({
        where: { orderId: cancelledOrder.id, toStatus: OrderStatus.CANCELLED },
      }),
    ).toBe(1);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: cancelCoupon.id } })).status,
    ).toBe('AVAILABLE');
  });

  it('allows only one transition when user cancel and payment callback race', async () => {
    const claimed = await createClaimedCoupon('取消支付并发券');
    const inventoryBefore = await getInventory();
    const order = await createOrder('cancel-pay-race', {
      quantity: 2,
      customerCouponId: claimed.id,
    });

    const [cancelResult, payResult] = await Promise.allSettled([
      ordersService.cancelOrder(customerId, order.id),
      paymentsService.mockPay(customerId, order.id),
    ]);
    const fulfilledCount = [cancelResult, payResult].filter(
      (result) => result.status === 'fulfilled',
    ).length;
    const rejected = [cancelResult, payResult].filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilledCount).toBe(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(AppError);
    expect((rejected[0]?.reason as AppError).code).toBe('INVALID_ORDER_STATUS');

    const finalOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    const inventoryAfter = await getInventory();
    const couponAfter = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });

    if (finalOrder.status === OrderStatus.CANCELLED) {
      expect(cancelResult.status).toBe('fulfilled');
      expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
      expect(inventoryAfter.stock).toBe(inventoryBefore.stock);
      expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved);
      expect(couponAfter).toMatchObject({ status: 'AVAILABLE', lockedOrderId: null });
      expect(finalOrder.statusLogs.at(-1)?.remark).toBe('用户取消订单');
    } else {
      expect(finalOrder.status).toBe(OrderStatus.PAID);
      expect(payResult.status).toBe('fulfilled');
      expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
      expect(inventoryAfter.stock).toBe(inventoryBefore.stock - 2);
      expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved + 2);
      expect(couponAfter).toMatchObject({ status: 'USED', usedOrderId: order.id });
      expect(finalOrder.statusLogs.at(-1)?.toStatus).toBe(OrderStatus.PAID);
    }
  });

  it('allows only one transition when expiry sweep and payment callback race', async () => {
    const claimed = await createClaimedCoupon('超时支付并发券');
    const inventoryBefore = await getInventory();
    const order = await createOrder('expiry-pay-race', {
      quantity: 2,
      customerCouponId: claimed.id,
    });
    await prisma.order.update({
      where: { id: order.id },
      data: { payExpireAt: new Date(Date.now() - 60_000) },
    });

    const [expireResult, payResult] = await Promise.allSettled([
      expiryService.expireDueOrders(new Date()),
      paymentsService.mockPay(customerId, order.id),
    ]);
    expect(expireResult.status).toBe('fulfilled');
    const expiredIds = expireResult.status === 'fulfilled' ? expireResult.value : [];
    const expired = expiredIds.includes(order.id);
    const paid = payResult.status === 'fulfilled';
    expect(paid).not.toBe(expired);

    const finalOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    const inventoryAfter = await getInventory();
    const couponAfter = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });

    if (finalOrder.status === OrderStatus.CANCELLED) {
      expect(expired).toBe(true);
      expect(payResult.status).toBe('rejected');
      expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(0);
      expect(inventoryAfter.stock).toBe(inventoryBefore.stock);
      expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved);
      expect(couponAfter).toMatchObject({ status: 'AVAILABLE', lockedOrderId: null });
      expect(finalOrder.statusLogs.at(-1)?.remark).toBe('超时未支付自动取消');
    } else {
      expect(finalOrder.status).toBe(OrderStatus.PAID);
      expect(paid).toBe(true);
      expect(expired).toBe(false);
      expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
      expect(inventoryAfter.stock).toBe(inventoryBefore.stock - 2);
      expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved + 2);
      expect(couponAfter).toMatchObject({ status: 'USED', usedOrderId: order.id });
    }
  });

  it('auto-completes a DELIVERING order past ORDER_AUTO_COMPLETE_HOURS and logs once', async () => {
    const order = await createDeliveringOrder('auto-complete');
    await prisma.order.update({
      where: { id: order.id },
      data: { deliveryRequestedAt: hoursAgo(25) },
    });

    const completedIds = await expiryService.autoCompleteDueOrders(new Date());
    expect(completedIds).toContain(order.id);

    const completed = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    expect(completed.status).toBe(OrderStatus.COMPLETED);
    expect(completed.statusLogs.at(-1)).toMatchObject({
      fromStatus: OrderStatus.DELIVERING,
      toStatus: OrderStatus.COMPLETED,
      remark: '系统超时自动确认收货',
    });
    const statusLogCount = completed.statusLogs.length;

    const repeatedScanIds = await expiryService.autoCompleteDueOrders(new Date());
    expect(repeatedScanIds).not.toContain(order.id);
    expect(await prisma.orderStatusLog.count({ where: { orderId: order.id } })).toBe(
      statusLogCount,
    );

    const confirmedAfterTimeout = await ordersService.confirmReceipt(customerId, order.id);
    expect(confirmedAfterTimeout.status).toBe(OrderStatus.COMPLETED);
    expect(await prisma.orderStatusLog.count({ where: { orderId: order.id } })).toBe(
      statusLogCount,
    );
  });

  it('leaves DELIVERING orders within the auto-complete window untouched', async () => {
    const order = await createDeliveringOrder('auto-complete-not-due');
    await prisma.order.update({
      where: { id: order.id },
      data: { deliveryRequestedAt: hoursAgo(23) },
    });

    const completedIds = await expiryService.autoCompleteDueOrders(new Date());
    expect(completedIds).not.toContain(order.id);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.DELIVERING);
  });

  it('falls back to updatedAt for legacy DELIVERING orders without deliveryRequestedAt', async () => {
    const order = await createDeliveringOrder('auto-complete-legacy');
    await prisma.order.update({
      where: { id: order.id },
      data: { deliveryRequestedAt: null, updatedAt: hoursAgo(25) },
    });

    const completedIds = await expiryService.autoCompleteDueOrders(new Date());
    expect(completedIds).toContain(order.id);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.COMPLETED);
  });

  it('disables auto completion when ORDER_AUTO_COMPLETE_HOURS is 0', async () => {
    const order = await createDeliveringOrder('auto-complete-disabled');
    await prisma.order.update({
      where: { id: order.id },
      data: { deliveryRequestedAt: hoursAgo(25) },
    });

    const completedIds = await withAutoCompleteHours('0', () =>
      expiryService.autoCompleteDueOrders(new Date()),
    );
    expect(completedIds).toEqual([]);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.DELIVERING);
  });

  it('skips auto completion while the order has a pending refund, then completes after rejection', async () => {
    const order = await createDeliveringOrder('auto-complete-refund');
    await prisma.order.update({
      where: { id: order.id },
      data: { deliveryRequestedAt: hoursAgo(25) },
    });
    const pending = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '待审核售后',
    });

    const skippedIds = await expiryService.autoCompleteDueOrders(new Date());
    expect(skippedIds).not.toContain(order.id);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.DELIVERING);

    await refundService.rejectRefund(pending.id, '核实不通过');
    const completedIds = await expiryService.autoCompleteDueOrders(new Date());
    expect(completedIds).toContain(order.id);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.COMPLETED);
  });

  it('allows only one COMPLETED transition when auto-complete races user confirm receipt', async () => {
    const order = await createDeliveringOrder('auto-complete-confirm-race');
    await prisma.order.update({
      where: { id: order.id },
      data: { deliveryRequestedAt: hoursAgo(25) },
    });

    const [autoResult, confirmResult] = await Promise.allSettled([
      expiryService.autoCompleteDueOrders(new Date()),
      ordersService.confirmReceipt(customerId, order.id),
    ]);
    expect(autoResult.status).toBe('fulfilled');
    expect(confirmResult.status).toBe('fulfilled');

    const finalOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    expect(finalOrder.status).toBe(OrderStatus.COMPLETED);
    expect(
      await prisma.orderStatusLog.count({
        where: { orderId: order.id, toStatus: OrderStatus.COMPLETED },
      }),
    ).toBe(1);
    expect(finalOrder.statusLogs.at(-1)?.remark).toBe(
      autoResult.status === 'fulfilled' && autoResult.value.includes(order.id)
        ? '系统超时自动确认收货'
        : '用户确认收货',
    );
  });
});
