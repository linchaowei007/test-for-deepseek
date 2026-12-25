import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../integrations/storage/storage.module';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { WechatSubscribeModule } from '../integrations/wechat-subscribe/wechat-subscribe.module';
import {
  AdminRefundsController,
  AdminSupplementsController,
  AdminWeighingController,
  OrderRefundsController,
  RefundsController,
} from './refunds.controller';
import { RefundService, DEFAULT_REFUND_EVIDENCE_UPLOAD_QUOTA, REFUND_EVIDENCE_UPLOAD_QUOTA } from './refunds.service';
import { WeighingService } from './weighing.service';

@Module({
  imports: [AuthModule, StorageModule, WechatSubscribeModule],
  controllers: [
    OrderRefundsController,
    RefundsController,
    AdminRefundsController,
    AdminWeighingController,
    AdminSupplementsController,
  ],
  providers: [
    WechatPayService,
    RefundService,
    {
      provide: REFUND_EVIDENCE_UPLOAD_QUOTA,
      useValue: DEFAULT_REFUND_EVIDENCE_UPLOAD_QUOTA,
    },
    WeighingService,
  ],
  exports: [RefundService, WeighingService],
})
export class RefundsModule {}
