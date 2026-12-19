import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../integrations/storage/storage.module';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import {
  AdminRefundsController,
  AdminSupplementsController,
  AdminWeighingController,
  OrderRefundsController,
  RefundsController,
} from './refunds.controller';
import { RefundService } from './refunds.service';
import { WeighingService } from './weighing.service';

@Module({
  imports: [AuthModule, StorageModule],
  controllers: [
    OrderRefundsController,
    RefundsController,
    AdminRefundsController,
    AdminWeighingController,
    AdminSupplementsController,
  ],
  providers: [WechatPayService, RefundService, WeighingService],
  exports: [RefundService, WeighingService],
})
export class RefundsModule {}
