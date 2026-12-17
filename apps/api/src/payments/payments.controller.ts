import { Body, Controller, Headers, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { wechatCallbackSchema, type WechatCallbackDto } from './payment.schema';
import { PaymentsService } from './payments.service';

@Controller('payments/wechat')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('callback')
  handleWechatCallback(
    @Body(new ZodValidationPipe(wechatCallbackSchema)) body: WechatCallbackDto,
    @Headers('x-wechatpay-signature') signature?: string,
  ): ReturnType<PaymentsService['handleWechatCallback']> {
    return this.paymentsService.handleWechatCallback(body, signature);
  }
}
