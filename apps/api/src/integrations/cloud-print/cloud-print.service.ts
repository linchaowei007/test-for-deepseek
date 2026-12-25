import { Injectable, Optional } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import { StoreClock } from '../../stores/store-clock';
import { MockIdempotencyCache } from '../mock-idempotency-cache';

export interface CloudPrintPickingSlipInput {
  idempotencyKey: string;
  orderNo: string;
  storeName: string;
  printCount: number;
  isReprint: boolean;
  content: string[];
}

export interface CloudPrintResult {
  provider: string;
  jobId: string;
  printedAt: Date;
}

@Injectable()
export class CloudPrintService {
  private readonly mockJobs: MockIdempotencyCache<CloudPrintResult>;

  constructor(
    private readonly clock: StoreClock = new StoreClock(),
    @Optional() mockJobs?: MockIdempotencyCache<CloudPrintResult>,
  ) {
    this.mockJobs = mockJobs ?? new MockIdempotencyCache<CloudPrintResult>(clock);
  }

  isMockEnabled(): boolean {
    return process.env.CLOUD_PRINT_MOCK === 'true';
  }

  async printPickingSlip(input: CloudPrintPickingSlipInput): Promise<CloudPrintResult> {
    if (!this.isMockEnabled()) {
      throw new AppError(ErrorCode.CLOUD_PRINT_FAILED, '云打印服务未配置', 501);
    }

    const existing = this.mockJobs.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }
    const result: CloudPrintResult = {
      provider: 'CLOUD_PRINT_MOCK',
      jobId: `mock-print-${input.orderNo}-${input.printCount}`,
      printedAt: this.clock.now(),
    };
    this.mockJobs.set(input.idempotencyKey, result);
    return result;
  }
}
