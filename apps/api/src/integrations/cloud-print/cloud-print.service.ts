import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';

export interface CloudPrintPickingSlipInput {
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
  isMockEnabled(): boolean {
    return process.env.CLOUD_PRINT_MOCK === 'true';
  }

  async printPickingSlip(input: CloudPrintPickingSlipInput): Promise<CloudPrintResult> {
    if (!this.isMockEnabled()) {
      throw new AppError(ErrorCode.CLOUD_PRINT_FAILED, '云打印服务未配置', 501);
    }

    return {
      provider: 'CLOUD_PRINT_MOCK',
      jobId: `mock-print-${input.orderNo}-${input.printCount}`,
      printedAt: new Date(),
    };
  }
}
