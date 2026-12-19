import { Body, Controller, Get, Headers, Param, Post, Query, UseGuards } from '@nestjs/common';
import { RefundStatus } from '@prisma/client';
import { AdminRoles } from '../auth/admin-role.decorator';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  createAdminRefundSchema,
  createCustomerRefundSchema,
  recordActualWeightSchema,
  refundStatusQuerySchema,
  rejectRefundSchema,
  uploadRefundEvidenceSchema,
  wechatRefundCallbackSchema,
  type CreateAdminRefundDto,
  type CreateCustomerRefundDto,
  type RecordActualWeightDto,
  type RefundStatusQuery,
  type RejectRefundDto,
  type UploadRefundEvidenceDto,
  type WechatRefundCallbackDto,
} from './refund.schema';
import { RefundService } from './refunds.service';
import { WeighingService } from './weighing.service';

@Controller('orders/:orderId/refunds')
@UseGuards(CustomerAuthGuard)
export class OrderRefundsController {
  constructor(private readonly refundService: RefundService) {}

  @Post()
  requestRefund(
    @CurrentCustomer() customerId: string,
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(createCustomerRefundSchema)) body: CreateCustomerRefundDto,
  ): ReturnType<RefundService['requestCustomerRefund']> {
    return this.refundService.requestCustomerRefund(customerId, orderId, body);
  }
}

@Controller('refunds')
export class RefundsController {
  constructor(private readonly refundService: RefundService) {}

  @Post('wechat/callback')
  handleWechatRefundCallback(
    @Body(new ZodValidationPipe(wechatRefundCallbackSchema)) body: WechatRefundCallbackDto,
    @Headers('x-wechatpay-signature') signature?: string,
  ): ReturnType<RefundService['handleWechatRefundCallback']> {
    return this.refundService.handleWechatRefundCallback(body, signature);
  }

  @Post('evidence-images')
  @UseGuards(CustomerAuthGuard)
  uploadEvidenceImage(
    @CurrentCustomer() customerId: string,
    @Body(new ZodValidationPipe(uploadRefundEvidenceSchema)) body: UploadRefundEvidenceDto,
  ): ReturnType<RefundService['uploadEvidenceImage']> {
    return this.refundService.uploadEvidenceImage(customerId, body.data);
  }

  @Get('mine')
  @UseGuards(CustomerAuthGuard)
  listMyRefunds(
    @CurrentCustomer() customerId: string,
  ): ReturnType<RefundService['listCustomerRefunds']> {
    return this.refundService.listCustomerRefunds(customerId);
  }
}

@Controller('admin/refunds')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles('ADMIN')
export class AdminRefundsController {
  constructor(private readonly refundService: RefundService) {}

  @Get()
  listRefunds(
    @Query(new ZodValidationPipe(refundStatusQuerySchema)) query: RefundStatusQuery,
  ): ReturnType<RefundService['listAdminRefunds']> {
    return this.refundService.listAdminRefunds(
      query.status ? (query.status as RefundStatus) : undefined,
    );
  }

  @Post()
  createRefund(
    @Body(new ZodValidationPipe(createAdminRefundSchema)) body: CreateAdminRefundDto,
  ): ReturnType<RefundService['createAdminRefund']> {
    return this.refundService.createAdminRefund(body);
  }

  @Get(':refundId')
  getRefund(
    @Param('refundId') refundId: string,
  ): ReturnType<RefundService['getAdminRefund']> {
    return this.refundService.getAdminRefund(refundId);
  }

  @Post(':refundId/approve')
  approveRefund(@Param('refundId') refundId: string): ReturnType<RefundService['approveRefund']> {
    return this.refundService.approveRefund(refundId);
  }

  @Post(':refundId/reject')
  rejectRefund(
    @Param('refundId') refundId: string,
    @Body(new ZodValidationPipe(rejectRefundSchema)) body: RejectRefundDto,
  ): ReturnType<RefundService['rejectRefund']> {
    return this.refundService.rejectRefund(refundId, body.reason);
  }
}

@Controller('admin/orders')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles('ADMIN', 'STAFF')
export class AdminWeighingController {
  constructor(private readonly weighingService: WeighingService) {}

  @Post(':orderId/items/:itemId/weight')
  recordActualWeight(
    @Param('orderId') orderId: string,
    @Param('itemId') itemId: string,
    @Body(new ZodValidationPipe(recordActualWeightSchema)) body: RecordActualWeightDto,
  ): ReturnType<WeighingService['recordActualWeight']> {
    return this.weighingService.recordActualWeight(orderId, itemId, body.actualWeightGrams);
  }
}

@Controller('admin/supplements')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles('ADMIN', 'STAFF')
export class AdminSupplementsController {
  constructor(private readonly weighingService: WeighingService) {}

  @Post(':chargeId/mock-pay')
  collectSupplement(
    @Param('chargeId') chargeId: string,
  ): ReturnType<WeighingService['collectSupplementWithMock']> {
    return this.weighingService.collectSupplementWithMock(chargeId);
  }
}
