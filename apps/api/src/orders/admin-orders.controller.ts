import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  orderStatusQuerySchema,
  orderTransitionSchema,
  type OrderStatusQuery,
  type OrderTransitionDto,
} from './order.schema';
import { OrdersService } from './orders.service';

@Controller('admin/orders')
@UseGuards(AdminAuthGuard)
export class AdminOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  listOrders(
    @Query(new ZodValidationPipe(orderStatusQuerySchema)) query: OrderStatusQuery,
  ): ReturnType<OrdersService['listAllOrders']> {
    return this.ordersService.listAllOrders(query.status);
  }

  @Get(':orderId')
  getOrder(@Param('orderId') orderId: string): ReturnType<OrdersService['getOrderForAdmin']> {
    return this.ordersService.getOrderForAdmin(orderId);
  }

  @Post(':orderId/transition')
  transitionOrder(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(orderTransitionSchema)) body: OrderTransitionDto,
  ): ReturnType<OrdersService['transitionOrderForAdmin']> {
    return this.ordersService.transitionOrderForAdmin(orderId, body.toStatus);
  }
}
