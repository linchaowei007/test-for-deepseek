import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PricingService } from './pricing.service';
import { quoteSchema, type QuoteDto } from './quote.schema';

@Controller('cart')
@UseGuards(CustomerAuthGuard)
export class CartController {
  constructor(private readonly pricingService: PricingService) {}

  @Post('quote')
  async quote(
    @Body(new ZodValidationPipe(quoteSchema)) body: QuoteDto,
  ): Promise<{ storeId: string; lines: Awaited<ReturnType<PricingService['quote']>>['lines']; totalCents: number }> {
    const result = await this.pricingService.quote(body.storeId, body.items);
    return { storeId: body.storeId, lines: result.lines, totalCents: result.totalCents };
  }
}
