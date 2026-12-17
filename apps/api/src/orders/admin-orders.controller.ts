import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { orderStatusQuerySchema, type OrderStatusQuery } from './order.schema';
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
}
