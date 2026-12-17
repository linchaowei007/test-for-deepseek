import { Module } from '@nestjs/common';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService, WechatPayService],
})
export class PaymentsModule {}
