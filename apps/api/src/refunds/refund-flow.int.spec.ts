import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  OrderStatus,
  PricingMode,
  PrismaClient,
  RefundStatus,
  RefundType,
  SupplementStatus,
} from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PricingService } from '../cart/pricing.service';
import { CouponService } from '../coupons/coupon.service';
import { InventoryService } from '../inventory/inventory.service';
import { LocalStorageDriver } from '../integrations/storage/local-storage.driver';
import { StorageService } from '../integrations/storage/storage.service';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../redis/rate-limit.service';
import { RedisService } from '../redis/redis.service';
import { cleanupExpiredEvidenceUploads } from './evidence-upload-cleanup';
import { RefundService } from './refunds.service';
import { WeighingService } from './weighing.service';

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
let uploadDir = '';
let storageService: StorageService;
let pricingService: PricingService;
let ordersService: OrdersService;
const wechatPayService = new WechatPayService();
let refundService: RefundService;
let weighingService: WeighingService;
let paymentsService: PaymentsService;

let storeId = '';
let pieceProductId = '';
let pieceSkuId = '';
let weightProductId = '';
let weightSkuId = '';
let customerId = '';
const extraCustomerIds: string[] = [];
const orderIds: string[] = [];
const couponIds: string[] = [];
let previousMockFlag: string | undefined;

const address = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  detail: '演示路 2 号',
  latitude: 39.9097,
  longitude: 116.3975,
};

beforeAll(async () => {
  previousMockFlag = process.env.WECHAT_PAY_MOCK;
  process.env.WECHAT_PAY_MOCK = 'true';

  uploadDir = await mkdtemp(join(tmpdir(), 'supermarket-refund-evidence-'));
  storageService = new StorageService(new LocalStorageDriver(uploadDir));
  pricingService = new PricingService(prismaService, couponService, storageService);
  ordersService = new OrdersService(
    prismaService,
    pricingService,
    inventoryService,
    couponService,
    storageService,
  );
  refundService = new RefundService(
    prismaService,
    wechatPayService,
    storageService,
    rateLimitService,
  );
  weighingService = new WeighingService(prismaService, refundService, wechatPayService);
  paymentsService = new PaymentsService(
    prismaService,
    wechatPayService,
    couponService,
    refundService,
  );

  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const store = await prisma.store.create({
    data: {
      name: `退款测试门店-${suffix}`,
      address: '测试地址',
      latitude: 39.9087,
      longitude: 116.3975,
      deliveryRadiusKm: 3,
    },
  });
  storeId = store.id;

  const pieceProduct = await prisma.product.create({
    data: { name: `计件测试商品-${suffix}` },
  });
  pieceProductId = pieceProduct.id;
  const pieceSku = await prisma.sku.create({
    data: {
      productId: pieceProductId,
      name: '标准规格',
      priceCents: 100,
      pricingMode: PricingMode.PIECE,
    },
  });
  pieceSkuId = pieceSku.id;

  const weightProduct = await prisma.product.create({
    data: { name: `称重测试商品-${suffix}` },
  });
  weightProductId = weightProduct.id;
  const weightSku = await prisma.sku.create({
    data: {
      productId: weightProductId,
      name: '散装 500g',
      priceCents: 599,
      pricingMode: PricingMode.WEIGHT,
    },
  });
  weightSkuId = weightSku.id;

  await prisma.inventory.createMany({
    data: [
      { storeId, skuId: pieceSkuId, stock: 100, reserved: 0 },
      { storeId, skuId: weightSkuId, stock: 100, reserved: 0 },
    ],
  });

  const customer = await prisma.customer.create({
    data: { nickname: `退款测试用户-${suffix}` },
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
    await prisma.supplementCharge.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.refundOrder.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderStatusLog.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  const customerIdsToCleanup = [customerId, ...extraCustomerIds].filter(Boolean);
  if (customerIdsToCleanup.length > 0) {
    await prisma.refundEvidenceUpload.deleteMany({
      where: { customerId: { in: customerIdsToCleanup } },
    });
    await prisma.customerCoupon.deleteMany({
      where: { customerId: { in: customerIdsToCleanup } },
    });
    await prisma.customer.deleteMany({
      where: { id: { in: customerIdsToCleanup } },
    });
  }
  if (couponIds.length > 0) {
    await prisma.coupon.deleteMany({ where: { id: { in: couponIds } } });
  }
  if (storeId) {
    await prisma.inventory.deleteMany({ where: { storeId } });
  }
  if (pieceSkuId) {
    await prisma.sku.deleteMany({ where: { id: pieceSkuId } });
  }
  if (weightSkuId) {
    await prisma.sku.deleteMany({ where: { id: weightSkuId } });
  }
  if (pieceProductId) {
    await prisma.product.deleteMany({ where: { id: pieceProductId } });
  }
  if (weightProductId) {
    await prisma.product.deleteMany({ where: { id: weightProductId } });
  }
  if (storeId) {
    await prisma.store.deleteMany({ where: { id: storeId } });
  }
  if (previousMockFlag === undefined) {
    delete process.env.WECHAT_PAY_MOCK;
  } else {
    process.env.WECHAT_PAY_MOCK = previousMockFlag;
  }
  await redisService.onModuleDestroy();
  await prisma.$disconnect();
  if (uploadDir) {
    await rm(uploadDir, { recursive: true, force: true });
  }
});

let keySeq = 0;
async function createPieceOrder(quantity: number) {
  keySeq += 1;
  const order = await ordersService.createOrder(
    customerId,
    `refund-${Date.now()}-${keySeq}`,
    {
      storeId,
      items: [{ skuId: pieceSkuId, quantity }],
      address,
    },
  );
  orderIds.push(order.id);
  return order;
}

async function createWeightOrder(estimatedWeightGrams: number) {
  keySeq += 1;
  const order = await ordersService.createOrder(
    customerId,
    `refund-weight-${Date.now()}-${keySeq}`,
    {
      storeId,
      items: [{ skuId: weightSkuId, quantity: 1, estimatedWeightGrams }],
      address,
    },
  );
  orderIds.push(order.id);
  return order;
}

async function payOrder(orderId: string) {
  return paymentsService.mockPay(customerId, orderId);
}

describe('Refund flow (integration)', () => {
  it('rejects refunds for unpaid orders', async () => {
    const order = await createPieceOrder(3);

    await expect(
      refundService.requestCustomerRefund(customerId, order.id, { cancelAndRefund: true }),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
    await expect(
      refundService.requestCustomerRefund(customerId, order.id, { amountCents: 100 }),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
    expect(await prisma.refundOrder.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('enforces cumulative refund cap across multiple partial refunds', async () => {
    const order = await createPieceOrder(3);
    await payOrder(order.id);

    const first = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '部分商品破损',
    });
    expect(first).toMatchObject({
      status: RefundStatus.PENDING,
      amountCents: 100,
      type: RefundType.AFTER_SALE,
    });
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.PAID);

    const firstApproved = await refundService.approveRefund(first.id);
    expect(firstApproved.status).toBe(RefundStatus.SUCCESS);
    expect(firstApproved.orderStatus).toBe(OrderStatus.PAID);
    expect(firstApproved.providerRefundNo).toBe(`mock-refund-${first.refundNo}`);

    await expect(
      refundService.requestCustomerRefund(customerId, order.id, { amountCents: 201 }),
    ).rejects.toMatchObject({ code: 'REFUND_AMOUNT_EXCEEDED' });

    const second = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 200,
      reason: '剩余商品退款',
    });
    const secondApproved = await refundService.approveRefund(second.id);
    expect(secondApproved.status).toBe(RefundStatus.SUCCESS);
    expect(secondApproved.orderStatus).toBe(OrderStatus.REFUNDED);

    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { refundOrders: true, statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    expect(stored.status).toBe(OrderStatus.REFUNDED);
    expect(stored.refundOrders).toHaveLength(2);
    expect(stored.refundOrders.reduce((sum, refund) => sum + refund.amountCents, 0)).toBe(300);
    expect(stored.statusLogs.map((log) => log.toStatus)).toEqual([
      OrderStatus.PENDING_PAYMENT,
      OrderStatus.PAID,
      OrderStatus.REFUNDING,
      OrderStatus.PAID,
      OrderStatus.REFUNDING,
      OrderStatus.REFUNDED,
    ]);

    await expect(
      refundService.requestCustomerRefund(customerId, order.id, { amountCents: 1 }),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
  });

  it('handles repeated refund callbacks idempotently and verifies signatures', async () => {
    const order = await createPieceOrder(3);
    await payOrder(order.id);
    const refund = await refundService.createAdminRefund({
      orderId: order.id,
      amountCents: 50,
      reason: '客服补偿',
    });
    expect(refund.status).toBe(RefundStatus.SUCCESS);

    const statusLogsBefore = await prisma.orderStatusLog.count({ where: { orderId: order.id } });
    const { payload, signature } = wechatPayService.requestRefund({
      refundNo: refund.refundNo,
      amountCents: refund.amountCents,
    });

    await expect(
      refundService.handleWechatRefundCallback(payload, 'bad-signature'),
    ).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });

    const replay = await refundService.handleWechatRefundCallback(payload, signature);
    expect(replay).toMatchObject({
      status: RefundStatus.SUCCESS,
      idempotent: true,
      providerRefundNo: `mock-refund-${refund.refundNo}`,
    });
    expect(await prisma.refundOrder.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.orderStatusLog.count({ where: { orderId: order.id } })).toBe(
      statusLogsBefore,
    );
  });

  it('refunds PAID orders directly and requires review after picking starts', async () => {
    const paidOrder = await createPieceOrder(3);
    await payOrder(paidOrder.id);

    await expect(
      refundService.requestCustomerRefund(customerId, paidOrder.id, {
        cancelAndRefund: true,
        amountCents: 100,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const direct = await refundService.requestCustomerRefund(customerId, paidOrder.id, {
      cancelAndRefund: true,
    });
    expect(direct).toMatchObject({
      status: RefundStatus.SUCCESS,
      type: RefundType.CUSTOMER_CANCEL,
      amountCents: 300,
      orderStatus: OrderStatus.REFUNDED,
    });

    const pickedOrder = await createPieceOrder(3);
    await payOrder(pickedOrder.id);
    await ordersService.transitionOrderForAdmin(pickedOrder.id, 'PICKING');

    await expect(
      refundService.requestCustomerRefund(customerId, pickedOrder.id, { cancelAndRefund: true }),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });

    const pending = await refundService.requestCustomerRefund(customerId, pickedOrder.id, {
      amountCents: 100,
      reason: '少送一件',
    });
    expect(pending.status).toBe(RefundStatus.PENDING);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: pickedOrder.id } })).status,
    ).toBe(OrderStatus.PICKING);

    const rejected = await refundService.rejectRefund(pending.id, '核实无少送');
    expect(rejected).toMatchObject({ status: RefundStatus.FAILED, orderStatus: OrderStatus.PICKING });
    expect(rejected.reason).toContain('驳回原因：核实无少送');

    const retried = await refundService.requestCustomerRefund(customerId, pickedOrder.id, {
      amountCents: 100,
      reason: '再次申请',
    });
    const approved = await refundService.approveRefund(retried.id);
    expect(approved).toMatchObject({
      status: RefundStatus.SUCCESS,
      orderStatus: OrderStatus.PICKING,
    });
    const logs = await prisma.orderStatusLog.findMany({
      where: { orderId: pickedOrder.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.map((log) => log.toStatus)).toEqual([
      OrderStatus.PENDING_PAYMENT,
      OrderStatus.PAID,
      OrderStatus.PICKING,
      OrderStatus.REFUNDING,
      OrderStatus.PICKING,
    ]);
  });

  it('writes Chinese order status names in refund status log remarks', async () => {
    const order = await createPieceOrder(3);
    await payOrder(order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    const partial = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '部分退款中文日志',
    });
    await refundService.approveRefund(partial.id);

    const rejected = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '驳回中文日志',
    });
    const rejectSpy = vi.spyOn(wechatPayService, 'requestRefund').mockImplementationOnce(() => {
      throw new Error('simulated async wechat refund');
    });
    try {
      await expect(refundService.approveRefund(rejected.id)).rejects.toThrow(
        'simulated async wechat refund',
      );
    } finally {
      rejectSpy.mockRestore();
    }
    await refundService.rejectRefund(rejected.id, '审核不通过');

    const failed = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '失败回调中文日志',
    });
    const spy = vi.spyOn(wechatPayService, 'requestRefund').mockImplementationOnce(() => {
      throw new Error('simulated async wechat refund');
    });
    try {
      await expect(refundService.approveRefund(failed.id)).rejects.toThrow(
        'simulated async wechat refund',
      );
    } finally {
      spy.mockRestore();
    }
    const failedPayload = {
      refundNo: failed.refundNo,
      providerRefundNo: `mock-refund-${failed.refundNo}`,
      amountCents: failed.amountCents,
      status: 'FAILED' as const,
    };
    await expect(
      refundService.handleWechatRefundCallback(
        failedPayload,
        wechatPayService.computeMockRefundSignature(failedPayload),
      ),
    ).resolves.toMatchObject({
      status: RefundStatus.FAILED,
      orderStatus: OrderStatus.PICKING,
    });

    const logs = await prisma.orderStatusLog.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'asc' },
    });
    const remarks = logs.map((log) => log.remark ?? '');
    expect(remarks).toEqual(
      expect.arrayContaining([
        expect.stringContaining('部分退款完成，订单恢复为 拣货中'),
        expect.stringContaining('退款申请驳回，订单恢复为 拣货中'),
        expect.stringContaining('退款失败，订单恢复为 拣货中'),
      ]),
    );
    for (const remark of remarks) {
      expect(remark).not.toMatch(/PICKING|DELIVERING|COMPLETED|REFUNDING|REFUNDED/);
    }
  });

  it('blocks admin fulfillment while a refund request is pending', async () => {
    const order = await createPieceOrder(2);
    await payOrder(order.id);
    const pending = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '待审核售后',
    });

    await expect(
      ordersService.transitionOrderForAdmin(order.id, 'PICKING'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    await refundService.rejectRefund(pending.id, '不符合条件');
    const picking = await ordersService.transitionOrderForAdmin(order.id, 'PICKING');
    expect(picking.status).toBe(OrderStatus.PICKING);
  });

  it('restores the actual status before refunding instead of a stale request status', async () => {
    const order = await createPieceOrder(2);
    await payOrder(order.id);
    const pending = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '历史脏数据复现',
    });
    await prisma.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.COMPLETED },
    });

    const spy = vi.spyOn(wechatPayService, 'requestRefund').mockImplementationOnce(() => {
      throw new Error('simulated async wechat refund');
    });
    try {
      await expect(refundService.approveRefund(pending.id)).rejects.toThrow(
        'simulated async wechat refund',
      );
    } finally {
      spy.mockRestore();
    }

    const refunding = await prisma.refundOrder.findUniqueOrThrow({ where: { id: pending.id } });
    expect(refunding.fromStatus).toBe(OrderStatus.COMPLETED);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.REFUNDING);

    const rejected = await refundService.rejectRefund(pending.id, '审核不通过');
    expect(rejected.orderStatus).toBe(OrderStatus.COMPLETED);
    expect(rejected.fromStatus).toBe(OrderStatus.COMPLETED);
    const logs = await prisma.orderStatusLog.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(logs.slice(-2).map((log) => log.toStatus)).toEqual([
      OrderStatus.REFUNDING,
      OrderStatus.COMPLETED,
    ]);
    expect(logs.at(-2)?.fromStatus).toBe(OrderStatus.COMPLETED);
  });

  it('blocks admin fulfillment transitions while the order is refunding', async () => {
    const order = await createPieceOrder(2);
    await payOrder(order.id);
    const pending = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '异步退款',
    });

    const spy = vi.spyOn(wechatPayService, 'requestRefund').mockImplementationOnce(() => {
      throw new Error('simulated async wechat refund');
    });
    try {
      await expect(refundService.approveRefund(pending.id)).rejects.toThrow(
        'simulated async wechat refund',
      );
    } finally {
      spy.mockRestore();
    }

    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.REFUNDING);

    for (const target of ['PICKING', 'DELIVERING', 'COMPLETED'] as const) {
      await expect(
        ordersService.transitionOrderForAdmin(order.id, target),
      ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
    }
  });

  it('creates a separate late-payment refund for each distinct transaction id', async () => {
    const order = await createPieceOrder(2);
    await ordersService.cancelOrder(customerId, order.id);

    const firstPayload = {
      orderNo: order.orderNo,
      transactionId: `late-tx-a-${Date.now()}`,
      amountCents: 200,
    };
    const secondPayload = {
      orderNo: order.orderNo,
      transactionId: `late-tx-b-${Date.now()}`,
      amountCents: 200,
    };

    const first = await paymentsService.handleWechatCallback(
      firstPayload,
      wechatPayService.computeMockSignature(firstPayload),
    );
    const second = await paymentsService.handleWechatCallback(
      secondPayload,
      wechatPayService.computeMockSignature(secondPayload),
    );

    expect(first.autoRefundNo).toMatch(/^RF/);
    expect(second.autoRefundNo).toMatch(/^RF/);
    expect(second.autoRefundNo).not.toBe(first.autoRefundNo);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(2);

    const refunds = await prisma.refundOrder.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(refunds).toHaveLength(2);
    expect(refunds.map((refund) => refund.sourceTransactionId).sort()).toEqual(
      [firstPayload.transactionId, secondPayload.transactionId].sort(),
    );
    expect(
      refunds.every(
        (refund) =>
          refund.type === RefundType.LATE_PAYMENT &&
          refund.status === RefundStatus.SUCCESS &&
          refund.amountCents === 200,
      ),
    ).toBe(true);
  });

  it('auto-refunds a payment callback that arrives after order cancellation', async () => {
    const order = await createPieceOrder(2);
    await ordersService.cancelOrder(customerId, order.id);

    const payload = {
      orderNo: order.orderNo,
      transactionId: `late-tx-${Date.now()}`,
      amountCents: 200,
    };
    const signature = wechatPayService.computeMockSignature(payload);

    await expect(
      paymentsService.handleWechatCallback(payload, 'bad-signature'),
    ).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });

    const result = await paymentsService.handleWechatCallback(payload, signature);
    expect(result).toMatchObject({
      orderNo: order.orderNo,
      status: OrderStatus.CANCELLED,
      transactionId: payload.transactionId,
      idempotent: false,
    });
    expect(result.autoRefundNo).toMatch(/^RF/);

    const refund = await prisma.refundOrder.findFirstOrThrow({ where: { orderId: order.id } });
    expect(refund).toMatchObject({
      type: RefundType.LATE_PAYMENT,
      status: RefundStatus.SUCCESS,
      amountCents: 200,
      providerRefundNo: `mock-refund-${refund.refundNo}`,
    });
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.CANCELLED);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);

    const replay = await paymentsService.handleWechatCallback(payload, signature);
    expect(replay).toMatchObject({ idempotent: true, status: OrderStatus.CANCELLED });
    expect(await prisma.refundOrder.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.payment.count({ where: { orderId: order.id } })).toBe(1);
  });
});

describe('Refund evidence images (integration)', () => {
  function pngBuffer(label: string): Buffer {
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(label),
    ]);
  }

  it('uploads evidence through storage and returns image urls on refund views', async () => {
    const first = await refundService.uploadEvidenceImage(
      customerId,
      pngBuffer('evidence-one').toString('base64'),
    );
    const second = await refundService.uploadEvidenceImage(
      customerId,
      pngBuffer('evidence-two').toString('base64'),
    );
    expect(first.objectKey).toMatch(/^refunds\/[0-9a-f-]+\.png$/);
    expect(first.contentType).toBe('image/png');
    expect(first.url).toBe(`/api/v1/uploads/${first.objectKey}`);
    await expect(storageService.exists(first.objectKey)).resolves.toBe(true);

    const order = await createPieceOrder(2);
    await payOrder(order.id);
    const refund = await refundService.requestCustomerRefund(customerId, order.id, {
      amountCents: 100,
      reason: '商品破损',
      evidenceObjectKeys: [second.objectKey, first.objectKey],
    });
    expect(refund.status).toBe(RefundStatus.PENDING);
    expect(refund.evidenceImages).toEqual([
      { id: expect.any(String), objectKey: second.objectKey, url: second.url, sortOrder: 0 },
      { id: expect.any(String), objectKey: first.objectKey, url: first.url, sortOrder: 1 },
    ]);

    const customerRefunds = await refundService.listCustomerRefunds(customerId);
    const customerRefund = customerRefunds.find((item) => item.id === refund.id);
    expect(customerRefund?.evidenceImages.map((image) => image.url)).toEqual([
      second.url,
      first.url,
    ]);

    const adminRefunds = await refundService.listAdminRefunds(RefundStatus.PENDING);
    const adminRefund = adminRefunds.find((item) => item.id === refund.id);
    expect(adminRefund?.evidenceImages.map((image) => image.url)).toEqual([
      second.url,
      first.url,
    ]);

    const adminDetail = await refundService.getAdminRefund(refund.id);
    expect(adminDetail.evidenceImages.map((image) => image.url)).toEqual([
      second.url,
      first.url,
    ]);

    const orderDetail = await ordersService.getOrder(customerId, order.id);
    const orderRefund = orderDetail.refundOrders.find((item) => item.id === refund.id);
    expect(orderRefund?.evidenceImages.map((image) => image.url)).toEqual([
      second.url,
      first.url,
    ]);
  });

  it('rejects non-image uploads and invalid evidence object keys', async () => {
    await expect(
      refundService.uploadEvidenceImage(
        customerId,
        Buffer.from('not-an-image').toString('base64'),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const order = await createPieceOrder(2);
    await payOrder(order.id);
    const valid = await refundService.uploadEvidenceImage(
      customerId,
      pngBuffer('valid').toString('base64'),
    );
    await storageService.put('products/not-refund.png', pngBuffer('product'), 'image/png');
    const tooManyKeys: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const key = `refunds/too-many-${index}.png`;
      await storageService.put(key, pngBuffer(`many-${index}`), 'image/png');
      tooManyKeys.push(key);
    }

    const invalidCases: string[][] = [
      [valid.objectKey, valid.objectKey],
      ['../secret.png'],
      ['products/not-refund.png'],
      ['refunds/missing.png'],
      tooManyKeys,
    ];
    for (const evidenceObjectKeys of invalidCases) {
      await expect(
        refundService.requestCustomerRefund(customerId, order.id, {
          amountCents: 100,
          reason: '非法凭证',
          evidenceObjectKeys,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(await prisma.refundOrder.count({ where: { orderId: order.id } })).toBe(0);
  });

  it('limits evidence uploads by customer frequency and daily quota', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const quotaCustomer = await prisma.customer.create({
      data: { nickname: `凭证限流用户-${suffix}` },
    });
    extraCustomerIds.push(quotaCustomer.id);
    const limitedService = new RefundService(
      prismaService,
      wechatPayService,
      storageService,
      rateLimitService,
      { perMinute: 2, perDay: 10 },
    );
    const now = new Date();
    const expiredUpload = await prisma.refundEvidenceUpload.create({
      data: {
        customerId: quotaCustomer.id,
        objectKey: 'refunds/expired-quota.png',
        createdAt: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
      },
    });

    const first = await limitedService.uploadEvidenceImage(
      quotaCustomer.id,
      pngBuffer('quota-one').toString('base64'),
      now,
    );
    expect(
      await prisma.refundEvidenceUpload.findUnique({ where: { id: expiredUpload.id } }),
    ).toBeNull();
    await limitedService.uploadEvidenceImage(
      quotaCustomer.id,
      pngBuffer('quota-two').toString('base64'),
      now,
    );
    expect(first.objectKey).toMatch(/^refunds\//);

    await expect(
      limitedService.uploadEvidenceImage(
        quotaCustomer.id,
        pngBuffer('quota-burst').toString('base64'),
        now,
      ),
    ).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      httpStatus: 429,
      message: expect.stringContaining('频繁'),
    });
    expect(
      await prisma.refundEvidenceUpload.count({ where: { customerId: quotaCustomer.id } }),
    ).toBe(2);

    const otherQuotaCustomer = await prisma.customer.create({
      data: { nickname: `凭证限流隔离用户-${suffix}` },
    });
    extraCustomerIds.push(otherQuotaCustomer.id);
    await expect(
      limitedService.uploadEvidenceImage(
        otherQuotaCustomer.id,
        pngBuffer('quota-other-customer').toString('base64'),
        now,
      ),
    ).resolves.toMatchObject({ objectKey: expect.stringMatching(/^refunds\//) });

    const dailyCustomer = await prisma.customer.create({
      data: { nickname: `凭证日限额用户-${suffix}` },
    });
    extraCustomerIds.push(dailyCustomer.id);
    const dailyService = new RefundService(
      prismaService,
      wechatPayService,
      storageService,
      rateLimitService,
      { perMinute: 10, perDay: 2 },
    );
    for (let index = 0; index < 2; index += 1) {
      await dailyService.uploadEvidenceImage(
        dailyCustomer.id,
        pngBuffer(`quota-daily-${index}`).toString('base64'),
        now,
      );
    }
    await expect(
      dailyService.uploadEvidenceImage(
        dailyCustomer.id,
        pngBuffer('quota-daily-over').toString('base64'),
        now,
      ),
    ).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      httpStatus: 429,
      message: expect.stringContaining('今日'),
    });
    expect(
      await prisma.refundEvidenceUpload.count({ where: { customerId: dailyCustomer.id } }),
    ).toBe(2);

    await Promise.all(
      [quotaCustomer.id, otherQuotaCustomer.id, dailyCustomer.id].map((id) =>
        redisService.client.del(
          `supermarket:ratelimit:refund-evidence:${id}:minute`,
          `supermarket:ratelimit:refund-evidence:${id}:day`,
        ),
      ),
    );
  });

  it('cleans up expired evidence upload quota records globally', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const cleanupCustomer = await prisma.customer.create({
      data: { nickname: `配额清理用户-${suffix}` },
    });
    extraCustomerIds.push(cleanupCustomer.id);
    const expired = await prisma.refundEvidenceUpload.create({
      data: {
        customerId: cleanupCustomer.id,
        objectKey: `refunds/expired-${suffix}.png`,
        createdAt: new Date('2000-01-01T00:00:00.000Z'),
      },
    });
    const retained = await prisma.refundEvidenceUpload.create({
      data: {
        customerId: cleanupCustomer.id,
        objectKey: `refunds/retained-${suffix}.png`,
        createdAt: new Date('2000-01-02T12:00:00.000Z'),
      },
    });

    const summary = await cleanupExpiredEvidenceUploads(prisma, {
      now: new Date('2000-01-03T00:00:00.000Z'),
    });

    expect(summary).toMatchObject({
      deleted: expect.any(Number),
      cutoff: '2000-01-02T00:00:00.000Z',
      dryRun: false,
    });
    expect(summary.deleted).toBeGreaterThanOrEqual(1);
    expect(
      await prisma.refundEvidenceUpload.findUnique({ where: { id: expired.id } }),
    ).toBeNull();
    expect(
      await prisma.refundEvidenceUpload.findUnique({ where: { id: retained.id } }),
    ).not.toBeNull();

    const dryRun = await cleanupExpiredEvidenceUploads(prisma, {
      now: new Date('2000-01-04T00:00:00.000Z'),
      dryRun: true,
    });
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.deleted).toBeGreaterThanOrEqual(1);
    expect(
      await prisma.refundEvidenceUpload.findUnique({ where: { id: retained.id } }),
    ).not.toBeNull();
  });
});

describe('Weighing settlement (integration)', () => {
  it('creates a weight-difference refund once when actual weight is lower', async () => {
    const order = await createWeightOrder(500);
    expect(order.totalCents).toBe(599);
    await payOrder(order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    const result = await weighingService.recordActualWeight(order.id, order.items[0]!.id, 400);
    expect(result).toMatchObject({
      estimatedWeightGrams: 500,
      actualWeightGrams: 400,
      estimatedSubtotalCents: 599,
      actualSubtotalCents: 479,
      differenceCents: -120,
    });
    expect(result.refund).toMatchObject({
      type: RefundType.WEIGHT_DIFFERENCE,
      status: RefundStatus.SUCCESS,
      amountCents: 120,
      orderStatus: OrderStatus.PICKING,
    });
    expect(result.supplement).toBeNull();

    await expect(
      weighingService.recordActualWeight(order.id, order.items[0]!.id, 420),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      await prisma.refundOrder.count({
        where: { orderId: order.id, type: RefundType.WEIGHT_DIFFERENCE },
      }),
    ).toBe(1);

    const stored = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true, statusLogs: { orderBy: { createdAt: 'asc' } } },
    });
    expect(stored.items[0]).toMatchObject({
      pricingMode: PricingMode.WEIGHT,
      estimatedWeightGrams: 500,
      actualWeightGrams: 400,
      actualSubtotalCents: 479,
    });
    expect(stored.status).toBe(OrderStatus.PICKING);
    expect(stored.statusLogs.map((log) => log.toStatus)).toContain(OrderStatus.REFUNDING);

    const delivering = await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
    expect(delivering.status).toBe(OrderStatus.DELIVERING);
  });

  it('creates a supplement charge once when actual weight is higher and blocks delivery until paid', async () => {
    const order = await createWeightOrder(500);
    await payOrder(order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    await expect(
      ordersService.transitionOrderForAdmin(order.id, 'DELIVERING'),
    ).rejects.toMatchObject({ code: 'INVALID_WEIGHT_RECORD' });

    const result = await weighingService.recordActualWeight(order.id, order.items[0]!.id, 650);
    expect(result).toMatchObject({
      estimatedSubtotalCents: 599,
      actualSubtotalCents: 779,
      differenceCents: 180,
      refund: null,
    });
    expect(result.supplement).toMatchObject({
      amountCents: 180,
      status: SupplementStatus.PENDING_PAYMENT,
    });
    expect(
      await prisma.refundOrder.count({ where: { orderId: order.id } }),
    ).toBe(0);

    await expect(
      weighingService.recordActualWeight(order.id, order.items[0]!.id, 700),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await prisma.supplementCharge.count({ where: { orderId: order.id } })).toBe(1);

    await expect(
      ordersService.transitionOrderForAdmin(order.id, 'DELIVERING'),
    ).rejects.toMatchObject({ code: 'INVALID_WEIGHT_RECORD' });

    const chargeId = result.supplement!.id;
    const paid = await weighingService.collectSupplementWithMock(chargeId);
    expect(paid).toMatchObject({
      status: SupplementStatus.PAID,
      amountCents: 180,
      idempotent: false,
      providerTransactionId: expect.stringMatching(/^mock-supplement-SC/),
    });
    const paidAgain = await weighingService.collectSupplementWithMock(chargeId);
    expect(paidAgain.idempotent).toBe(true);

    const delivering = await ordersService.transitionOrderForAdmin(order.id, 'DELIVERING');
    expect(delivering.status).toBe(OrderStatus.DELIVERING);
  });

  it('caps weight-difference refund to the remaining refundable amount with coupons', async () => {
    const coupon = await couponService.createCoupon({
      title: '称重满减测试券',
      thresholdCents: 799,
      discountCents: 700,
      totalQuantity: 5,
      validFrom: new Date(Date.now() - 60 * 60 * 1000),
      validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    couponIds.push(coupon.id);
    const customerCoupon = await couponService.issueCoupon(coupon.id, customerId);

    keySeq += 1;
    const order = await ordersService.createOrder(
      customerId,
      `refund-weight-coupon-${Date.now()}-${keySeq}`,
      {
        storeId,
        items: [
          { skuId: pieceSkuId, quantity: 2 },
          { skuId: weightSkuId, quantity: 1, estimatedWeightGrams: 500 },
        ],
        address,
        customerCouponId: customerCoupon.id,
      },
    );
    orderIds.push(order.id);
    expect(order.totalCents).toBe(799);
    expect(order.discountCents).toBe(700);
    await payOrder(order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    const weightItem = order.items.find((item) => item.skuId === weightSkuId);
    expect(weightItem).toBeTruthy();
    const result = await weighingService.recordActualWeight(order.id, weightItem!.id, 1);

    expect(result).toMatchObject({
      estimatedSubtotalCents: 599,
      actualSubtotalCents: 1,
      differenceCents: -598,
    });
    expect(result.refund).toMatchObject({
      type: RefundType.WEIGHT_DIFFERENCE,
      status: RefundStatus.SUCCESS,
      amountCents: 99,
    });
    expect(result.supplement).toBeNull();

    const storedItem = await prisma.orderItem.findUniqueOrThrow({ where: { id: weightItem!.id } });
    expect(storedItem.actualWeightGrams).toBe(1);
    expect(storedItem.actualSubtotalCents).toBe(1);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status,
    ).toBe(OrderStatus.REFUNDED);
  });

  it('rejects weighing calls for non-weighed items and wrong order states', async () => {
    const order = await createPieceOrder(1);
    await payOrder(order.id);
    await ordersService.transitionOrderForAdmin(order.id, 'PICKING');

    await expect(
      weighingService.recordActualWeight(order.id, order.items[0]!.id, 500),
    ).rejects.toMatchObject({ code: 'INVALID_WEIGHT_RECORD' });

    const weightOrder = await createWeightOrder(500);
    await expect(
      weighingService.recordActualWeight(weightOrder.id, weightOrder.items[0]!.id, 500),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_STATUS' });
  });
});
