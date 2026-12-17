import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CouponService } from './coupon.service';

@Controller('coupons')
@UseGuards(CustomerAuthGuard)
export class CouponsController {
  constructor(private readonly couponService: CouponService) {}

  @Get('available')
  listAvailable(
    @CurrentCustomer() customerId: string,
  ): ReturnType<CouponService['listAvailableCoupons']> {
    return this.couponService.listAvailableCoupons(customerId);
  }

  @Get('mine')
  listMine(@CurrentCustomer() customerId: string): ReturnType<CouponService['listMyCoupons']> {
    return this.couponService.listMyCoupons(customerId);
  }

  @Post(':couponId/claim')
  claim(
    @CurrentCustomer() customerId: string,
    @Param('couponId') couponId: string,
  ): ReturnType<CouponService['claimCoupon']> {
    return this.couponService.claimCoupon(customerId, couponId);
  }
}
