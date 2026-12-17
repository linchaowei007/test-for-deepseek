import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PricingService } from './pricing.service';
import { quoteSchema, type QuoteDto } from './quote.schema';

@Controller('cart')
@UseGuards(CustomerAuthGuard)
export class CartController {
  constructor(private readonly pricingService: PricingService) {}

  @Post('quote')
  quote(
    @CurrentCustomer() customerId: string,
    @Body(new ZodValidationPipe(quoteSchema)) body: QuoteDto,
  ): Promise<{
    storeId: string;
    lines: Awaited<ReturnType<PricingService['quote']>>['lines'];
    totalCents: number;
    discountCents: number;
    payableCents: number;
    coupon: Awaited<ReturnType<PricingService['quoteForCustomer']>>['coupon'];
  }> {
    return this.pricingService
      .quoteForCustomer(customerId, body.storeId, body.items, body.customerCouponId)
      .then((result) => ({
        storeId: body.storeId,
        lines: result.lines,
        totalCents: result.totalCents,
        discountCents: result.discountCents,
        payableCents: result.payableCents,
        coupon: result.coupon,
      }));
  }
}
