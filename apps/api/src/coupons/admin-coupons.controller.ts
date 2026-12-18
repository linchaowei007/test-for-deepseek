import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AdminRoles } from '../auth/admin-role.decorator';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  createCouponSchema,
  issueCouponSchema,
  updateCouponSchema,
  type CreateCouponDto,
  type IssueCouponDto,
  type UpdateCouponDto,
} from './coupon.schema';
import { CouponService } from './coupon.service';

@Controller('admin/coupons')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles('ADMIN')
export class AdminCouponsController {
  constructor(private readonly couponService: CouponService) {}

  @Get()
  listCoupons(): ReturnType<CouponService['listAdminCoupons']> {
    return this.couponService.listAdminCoupons();
  }

  @Post()
  createCoupon(
    @Body(new ZodValidationPipe(createCouponSchema)) body: CreateCouponDto,
  ): ReturnType<CouponService['createCoupon']> {
    return this.couponService.createCoupon(body);
  }

  @Patch(':couponId')
  updateCoupon(
    @Param('couponId') couponId: string,
    @Body(new ZodValidationPipe(updateCouponSchema)) body: UpdateCouponDto,
  ): ReturnType<CouponService['updateCouponStatus']> {
    return this.couponService.updateCouponStatus(couponId, body.status);
  }

  @Post(':couponId/issue')
  issueCoupon(
    @Param('couponId') couponId: string,
    @Body(new ZodValidationPipe(issueCouponSchema)) body: IssueCouponDto,
  ): ReturnType<CouponService['issueCoupon']> {
    return this.couponService.issueCoupon(couponId, body.customerId);
  }
}
