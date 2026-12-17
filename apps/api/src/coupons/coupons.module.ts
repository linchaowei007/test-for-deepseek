import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminCouponsController } from './admin-coupons.controller';
import { CouponService } from './coupon.service';
import { CouponsController } from './coupons.controller';

@Module({
  imports: [AuthModule],
  controllers: [CouponsController, AdminCouponsController],
  providers: [CouponService],
  exports: [CouponService],
})
export class CouponsModule {}
