import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WechatPayService } from '../integrations/wechat-pay/wechat-pay.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [AuthModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, WechatPayService],
})
export class PaymentsModule {}
