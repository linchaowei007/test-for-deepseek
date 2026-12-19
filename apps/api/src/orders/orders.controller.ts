import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { createOrderSchema, parseIdempotencyKey, type CreateOrderDto } from './order.schema';
import { OrdersService } from './orders.service';

@Controller('orders')
@UseGuards(CustomerAuthGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  createOrder(
    @CurrentCustomer() customerId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(createOrderSchema)) body: CreateOrderDto,
  ): ReturnType<OrdersService['createOrder']> {
    return this.ordersService.createOrder(customerId, parseIdempotencyKey(idempotencyKey), body);
  }

  @Get()
  listOrders(@CurrentCustomer() customerId: string): ReturnType<OrdersService['listOrders']> {
    return this.ordersService.listOrders(customerId);
  }

  @Get(':orderId')
  getOrder(
    @CurrentCustomer() customerId: string,
    @Param('orderId') orderId: string,
  ): ReturnType<OrdersService['getOrder']> {
    return this.ordersService.getOrder(customerId, orderId);
  }

  @Post(':orderId/cancel')
  cancelOrder(
    @CurrentCustomer() customerId: string,
    @Param('orderId') orderId: string,
  ): ReturnType<OrdersService['cancelOrder']> {
    return this.ordersService.cancelOrder(customerId, orderId);
  }

  @Post(':orderId/confirm-receipt')
  @HttpCode(HttpStatus.OK)
  confirmReceipt(
    @CurrentCustomer() customerId: string,
    @Param('orderId') orderId: string,
  ): ReturnType<OrdersService['confirmReceipt']> {
    return this.ordersService.confirmReceipt(customerId, orderId);
  }
}
