import { Body, Controller, Headers, Post, UseGuards } from '@nestjs/common';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  mockPaySchema,
  wechatCallbackSchema,
  type MockPayDto,
  type WechatCallbackDto,
} from './payment.schema';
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

  @Post('mock-pay')
  @UseGuards(CustomerAuthGuard)
  mockPay(
    @CurrentCustomer() customerId: string,
    @Body(new ZodValidationPipe(mockPaySchema)) body: MockPayDto,
  ): ReturnType<PaymentsService['mockPay']> {
    return this.paymentsService.mockPay(customerId, body.orderId);
  }
}
