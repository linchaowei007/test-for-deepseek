import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CouponsModule } from '../coupons/coupons.module';
import { StorageModule } from '../integrations/storage/storage.module';
import { CartController } from './cart.controller';
import { PricingService } from './pricing.service';

@Module({
  imports: [AuthModule, CouponsModule, StorageModule],
  controllers: [CartController],
  providers: [PricingService],
  exports: [PricingService],
})
export class CartModule {}
