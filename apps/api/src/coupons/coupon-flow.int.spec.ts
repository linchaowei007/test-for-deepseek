import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { OrderStatus, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '@supermarket/shared';
import { PricingService } from '../cart/pricing.service';
import { InventoryService } from '../inventory/inventory.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../redis/rate-limit.service';
import { RedisService } from '../redis/redis.service';
import { RefundService } from '../refunds/refunds.service';
import { CouponService } from './coupon.service';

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

let storeId = '';
let productId = '';
let skuId = '';
let customerId = '';
let otherCustomerId = '';
const customerIds: string[] = [];
const couponIds: string[] = [];

const address = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

function nowWindow(): { validFrom: Date; validUntil: Date } {
  return {
    validFrom: new Date(Date.now() - 60 * 60 * 1000),
    validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
  };
}

async function createCoupon(overrides: Partial<Parameters<CouponService['createCoupon']>[0]> = {}) {
  const coupon = await couponService.createCoupon({
    title: '满 30 减 10',
    thresholdCents: 300,
    discountCents: 100,
    totalQuantity: 5,
    ...nowWindow(),
    ...overrides,
  });
  couponIds.push(coupon.id);
  return coupon;
}

async function expectErrorCode(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
    expect.unreachable('should throw');
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
  }
}

function orderKey(suffix: string): string {
  return `coupon-${Date.now()}-${suffix}-${Math.random().toString(36).slice(2, 7)}`;
}

beforeAll(async () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `优惠券测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const product = await prisma.product.create({
    data: { name: `优惠券测试商品-${suffix}` },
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
    data: { nickname: `优惠券测试用户-${suffix}` },
  });
  customerId = customer.id;
  const otherCustomer = await prisma.customer.create({
    data: { nickname: `优惠券测试用户B-${suffix}` },
  });
  otherCustomerId = otherCustomer.id;
  customerIds.push(customerId, otherCustomerId);
});

afterAll(async () => {
  const orders = await prisma.order.findMany({
    where: { customerId: { in: customerIds } },
    select: { id: true },
  });
  const orderIds = orders.map((order) => order.id);
  if (orderIds.length > 0) {
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  await prisma.customerCoupon.deleteMany({
    where: {
      OR: [{ customerId: { in: customerIds } }, { couponId: { in: couponIds } }],
    },
  });
  if (couponIds.length > 0) {
    await prisma.coupon.deleteMany({ where: { id: { in: couponIds } } });
  }
  if (customerIds.length > 0) {
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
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
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
});

describe('Coupon lifecycle (integration)', () => {
  it('claims, quotes, locks on order, redeems on payment and aligns payment amount', async () => {
    const coupon = await createCoupon({ title: '满 30 减 10' });

    const availableBefore = await couponService.listAvailableCoupons(customerId);
    expect(availableBefore.find((item) => item.id === coupon.id)).toMatchObject({
      remainingQuantity: 5,
      claimedByMe: false,
    });

    const claimed = await couponService.claimCoupon(customerId, coupon.id);
    expect(claimed.status).toBe('AVAILABLE');
    expect(claimed.title).toBe('满 30 减 10');

    const availableAfter = await couponService.listAvailableCoupons(customerId);
    expect(availableAfter.find((item) => item.id === coupon.id)).toMatchObject({
      remainingQuantity: 4,
      claimedByMe: true,
    });

    const mine = await couponService.listMyCoupons(customerId);
    expect(mine.find((item) => item.id === claimed.id)?.status).toBe('AVAILABLE');

    const quote = await pricingService.quoteForCustomer(
      customerId,
      storeId,
      [{ skuId, quantity: 2 }],
      claimed.id,
    );
    expect(quote).toMatchObject({
      totalCents: 300,
      discountCents: 100,
      payableCents: 200,
    });
    expect(quote.coupon?.customerCouponId).toBe(claimed.id);

    const inventoryBefore = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    const order = await ordersService.createOrder(customerId, orderKey('paid'), {
      storeId,
      items: [{ skuId, quantity: 2 }],
      address,
      customerCouponId: claimed.id,
    });

    expect(order).toMatchObject({
      status: OrderStatus.PENDING_PAYMENT,
      totalCents: 300,
      discountCents: 100,
      customerCouponId: claimed.id,
      couponTitle: '满 30 减 10',
      couponThresholdCents: 300,
      couponDiscountCents: 100,
    });
    expect(order.totalCents - order.discountCents).toBe(200);

    const lockedCoupon = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    expect(lockedCoupon).toMatchObject({
      status: 'LOCKED',
      lockedOrderId: order.id,
      usedOrderId: null,
    });
    const inventoryAfterOrder = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(inventoryAfterOrder.stock).toBe(inventoryBefore.stock - 2);
    expect(inventoryAfterOrder.reserved).toBe(inventoryBefore.reserved + 2);

    await expectErrorCode(
      ordersService.createOrder(customerId, orderKey('duplicate-coupon'), {
        storeId,
        items: [{ skuId, quantity: 2 }],
        address,
        customerCouponId: claimed.id,
      }),
      'COUPON_UNAVAILABLE',
    );
    const inventoryAfterRejected = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(inventoryAfterRejected).toEqual(inventoryAfterOrder);
    expect(await prisma.order.count({ where: { customerCouponId: claimed.id } })).toBe(1);

    const wrongAmount = order.totalCents;
    const wrongTransactionId = `wrong-${order.orderNo}`;
    const wrongPayload = {
      orderNo: order.orderNo,
      transactionId: wrongTransactionId,
      amountCents: wrongAmount,
    };
    await expectErrorCode(
      paymentsService.handleWechatCallback(
        wrongPayload,
        wechatPayService.computeMockSignature(wrongPayload),
      ),
      'PAYMENT_FAILED',
    );
    expect(await prisma.payment.count({ where: { transactionId: wrongTransactionId } })).toBe(0);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    ).toBe('LOCKED');

    const paid = await paymentsService.mockPay(customerId, order.id);
    expect(paid).toMatchObject({
      orderNo: order.orderNo,
      status: OrderStatus.PAID,
      idempotent: false,
    });

    const payment = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
    expect(payment.amountCents).toBe(200);
    expect(payment.amountCents).toBe(order.totalCents - order.discountCents);

    const usedCoupon = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    expect(usedCoupon).toMatchObject({
      status: 'USED',
      usedOrderId: order.id,
      lockedOrderId: null,
    });
    expect(usedCoupon.usedAt).not.toBeNull();

    const paidAgain = await paymentsService.mockPay(customerId, order.id);
    expect(paidAgain).toMatchObject({ status: OrderStatus.PAID, idempotent: true });
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    ).toBe('USED');

    const adminCoupon = (await couponService.listAdminCoupons()).find(
      (item) => item.id === coupon.id,
    );
    expect(adminCoupon).toMatchObject({ claimedCount: 1, usedCount: 1 });
  });

  it('releases the coupon on cancel and allows reusing it on a later order', async () => {
    const coupon = await createCoupon({
      title: '满 15 减 5',
      thresholdCents: 150,
      discountCents: 50,
    });
    const claimed = await couponService.claimCoupon(customerId, coupon.id);

    const firstOrder = await ordersService.createOrder(customerId, orderKey('cancel'), {
      storeId,
      items: [{ skuId, quantity: 1 }],
      address,
      customerCouponId: claimed.id,
    });
    expect(firstOrder.discountCents).toBe(50);
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    ).toBe('LOCKED');

    const cancelled = await ordersService.cancelOrder(customerId, firstOrder.id);
    expect(cancelled.status).toBe(OrderStatus.CANCELLED);

    const released = await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } });
    expect(released).toMatchObject({
      status: 'AVAILABLE',
      lockedOrderId: null,
      lockedAt: null,
      usedOrderId: null,
    });

    const secondOrder = await ordersService.createOrder(customerId, orderKey('reuse'), {
      storeId,
      items: [{ skuId, quantity: 1 }],
      address,
      customerCouponId: claimed.id,
    });
    expect(secondOrder.discountCents).toBe(50);
    const relocked = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    expect(relocked).toMatchObject({ status: 'LOCKED', lockedOrderId: secondOrder.id });

    const paid = await paymentsService.mockPay(customerId, secondOrder.id);
    expect(paid.status).toBe(OrderStatus.PAID);
    const payment = await prisma.payment.findFirstOrThrow({
      where: { orderId: secondOrder.id },
    });
    expect(payment.amountCents).toBe(100);
    const used = await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } });
    expect(used).toMatchObject({ status: 'USED', usedOrderId: secondOrder.id });
  });

  it('rejects threshold, ownership, expiry and duplicate issuance', async () => {
    const coupon = await createCoupon({ title: '满 30 减 10' });
    const claimed = await couponService.claimCoupon(customerId, coupon.id);

    await expectErrorCode(
      pricingService.quoteForCustomer(customerId, storeId, [{ skuId, quantity: 1 }], claimed.id),
      'COUPON_THRESHOLD_NOT_MET',
    );
    await expectErrorCode(
      ordersService.createOrder(customerId, orderKey('threshold'), {
        storeId,
        items: [{ skuId, quantity: 1 }],
        address,
        customerCouponId: claimed.id,
      }),
      'COUPON_THRESHOLD_NOT_MET',
    );
    expect(
      (await prisma.customerCoupon.findUniqueOrThrow({ where: { id: claimed.id } })).status,
    ).toBe('AVAILABLE');
    expect(await prisma.order.count({ where: { customerCouponId: claimed.id } })).toBe(0);

    await expectErrorCode(
      ordersService.createOrder(otherCustomerId, orderKey('other-owner'), {
        storeId,
        items: [{ skuId, quantity: 2 }],
        address,
        customerCouponId: claimed.id,
      }),
      'COUPON_NOT_OWNED',
    );

    const issued = await couponService.issueCoupon(coupon.id, otherCustomerId);
    expect(issued).toMatchObject({ status: 'AVAILABLE', title: '满 30 减 10' });
    await expectErrorCode(
      couponService.issueCoupon(coupon.id, otherCustomerId),
      'COUPON_ALREADY_CLAIMED',
    );
    expect(
      (await couponService.listMyCoupons(otherCustomerId)).some((item) => item.id === issued.id),
    ).toBe(true);

    const expiredCoupon = await createCoupon({
      title: '已过期券',
      validFrom: new Date(Date.now() - 2 * 60 * 60 * 1000),
      validUntil: new Date(Date.now() - 60 * 60 * 1000),
    });
    await expectErrorCode(
      couponService.claimCoupon(customerId, expiredCoupon.id),
      'COUPON_EXPIRED',
    );

    await prisma.coupon.update({
      where: { id: coupon.id },
      data: { validUntil: new Date(Date.now() - 1000) },
    });
    await expectErrorCode(
      pricingService.quoteForCustomer(customerId, storeId, [{ skuId, quantity: 2 }], claimed.id),
      'COUPON_EXPIRED',
    );
    await expectErrorCode(
      ordersService.createOrder(customerId, orderKey('expired'), {
        storeId,
        items: [{ skuId, quantity: 2 }],
        address,
        customerCouponId: claimed.id,
      }),
      'COUPON_EXPIRED',
    );
  });

  it('prevents concurrent duplicate use of the same coupon without leaking inventory', async () => {
    const coupon = await createCoupon({
      title: '并发测试券',
      thresholdCents: 150,
      discountCents: 50,
      totalQuantity: 2,
    });
    const claimed = await couponService.claimCoupon(customerId, coupon.id);

    const inventoryBefore = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });

    const attempts = await Promise.allSettled([
      ordersService.createOrder(customerId, orderKey('concurrent-a'), {
        storeId,
        items: [{ skuId, quantity: 1 }],
        address,
        customerCouponId: claimed.id,
      }),
      ordersService.createOrder(customerId, orderKey('concurrent-b'), {
        storeId,
        items: [{ skuId, quantity: 1 }],
        address,
        customerCouponId: claimed.id,
      }),
    ]);

    const fulfilled = attempts.filter(
      (result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof ordersService.createOrder>>> =>
        result.status === 'fulfilled',
    );
    const rejected = attempts.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(AppError);
    expect((rejected[0]?.reason as AppError).code).toBe('COUPON_UNAVAILABLE');

    const winner = fulfilled[0]?.value;
    expect(winner).toBeDefined();
    const ordersWithCoupon = await prisma.order.findMany({
      where: { customerCouponId: claimed.id },
    });
    expect(ordersWithCoupon).toHaveLength(1);
    expect(ordersWithCoupon[0]?.id).toBe(winner?.id);

    const lockedCoupon = await prisma.customerCoupon.findUniqueOrThrow({
      where: { id: claimed.id },
    });
    expect(lockedCoupon).toMatchObject({ status: 'LOCKED', lockedOrderId: winner?.id });

    const inventoryAfter = await prisma.inventory.findUniqueOrThrow({
      where: { storeId_skuId: { storeId, skuId } },
    });
    expect(inventoryAfter.stock).toBe(inventoryBefore.stock - 1);
    expect(inventoryAfter.reserved).toBe(inventoryBefore.reserved + 1);
  });

  it('prevents concurrent duplicate claims by the same customer', async () => {
    const coupon = await createCoupon({
      title: '并发领券测试',
      totalQuantity: 5,
    });

    const attempts = await Promise.allSettled([
      couponService.claimCoupon(customerId, coupon.id),
      couponService.claimCoupon(customerId, coupon.id),
    ]);
    const fulfilled = attempts.filter((result) => result.status === 'fulfilled');
    const rejected = attempts.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(AppError);
    expect((rejected[0]?.reason as AppError).code).toBe('COUPON_ALREADY_CLAIMED');

    const storedCoupon = await prisma.coupon.findUniqueOrThrow({ where: { id: coupon.id } });
    expect(storedCoupon.claimedCount).toBe(1);
    expect(
      await prisma.customerCoupon.count({ where: { couponId: coupon.id, customerId } }),
    ).toBe(1);
  });
});
