import { afterEach, describe, expect, it } from 'vitest';
import { CloudPrintService, type CloudPrintPickingSlipInput } from './cloud-print.service';

const originalMockFlag = process.env.CLOUD_PRINT_MOCK;

const slipInput: CloudPrintPickingSlipInput = {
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

  it('returns a deterministic mock print job when CLOUD_PRINT_MOCK is enabled', async () => {
    process.env.CLOUD_PRINT_MOCK = 'true';
    const service = new CloudPrintService();

    expect(service.isMockEnabled()).toBe(true);
    const first = await service.printPickingSlip(slipInput);
    const reprint = await service.printPickingSlip({
      ...slipInput,
      printCount: 2,
      isReprint: true,
    });

    expect(first).toMatchObject({
      provider: 'CLOUD_PRINT_MOCK',
      jobId: 'mock-print-202612250001-1',
    });
    expect(first.printedAt).toBeInstanceOf(Date);
    expect(reprint.jobId).toBe('mock-print-202612250001-2');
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
