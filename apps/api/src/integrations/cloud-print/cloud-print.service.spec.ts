import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreClock } from '../../stores/store-clock';
import { CloudPrintService, type CloudPrintPickingSlipInput } from './cloud-print.service';

const originalMockFlag = process.env.CLOUD_PRINT_MOCK;

const slipInput: CloudPrintPickingSlipInput = {
  idempotencyKey: 'picking-slip:202612250001:1',
  orderNo: '202612250001',
  storeName: '本地超市演示店',
  printCount: 1,
  isReprint: false,
  content: ['门店：本地超市演示店', '订单号：202612250001'],
};

describe('CloudPrintService (mock)', () => {
  afterEach(() => {
    if (originalMockFlag === undefined) {
      delete process.env.CLOUD_PRINT_MOCK;
    } else {
      process.env.CLOUD_PRINT_MOCK = originalMockFlag;
    }
  });

  it('uses the injected clock and deduplicates retries by idempotency key', async () => {
    process.env.CLOUD_PRINT_MOCK = 'true';
    const fixedNow = new Date('2026-12-25T04:00:00.000Z');
    const later = new Date('2026-12-25T04:05:00.000Z');
    const clock = new StoreClock();
    const nowSpy = vi.spyOn(clock, 'now').mockReturnValue(fixedNow);
    const service = new CloudPrintService(clock);

    expect(service.isMockEnabled()).toBe(true);
    const first = await service.printPickingSlip(slipInput);
    expect(first).toMatchObject({
      provider: 'CLOUD_PRINT_MOCK',
      jobId: 'mock-print-202612250001-1',
      printedAt: fixedNow,
    });

    nowSpy.mockReturnValue(later);
    const retried = await service.printPickingSlip(slipInput);
    expect(retried).toEqual(first);

    const reprint = await service.printPickingSlip({
      ...slipInput,
      idempotencyKey: 'picking-slip:202612250001:2',
      printCount: 2,
      isReprint: true,
    });
    expect(reprint).toMatchObject({
      jobId: 'mock-print-202612250001-2',
      printedAt: later,
    });
  });

  it('rejects printing with a 501 error when the mock switch is off', async () => {
    process.env.CLOUD_PRINT_MOCK = 'false';
    const service = new CloudPrintService();

    expect(service.isMockEnabled()).toBe(false);
    await expect(service.printPickingSlip(slipInput)).rejects.toMatchObject({
      code: 'CLOUD_PRINT_FAILED',
      httpStatus: 501,
      message: '云打印服务未配置',
    });
  });
});
