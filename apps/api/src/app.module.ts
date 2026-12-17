import { Module } from '@nestjs/common';
import { AddressesModule } from './addresses/addresses.module';
import { AuthModule } from './auth/auth.module';
import { CartModule } from './cart/cart.module';
import { CatalogModule } from './catalog/catalog.module';
import { CouponsModule } from './coupons/coupons.module';
import { CustomersModule } from './customers/customers.module';
import { HealthController } from './health/health.controller';
import { InventoryModule } from './inventory/inventory.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { PrismaModule } from './prisma/prisma.module';
import { RefundsModule } from './refunds/refunds.module';
import { StoresModule } from './stores/stores.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    StoresModule,
    InventoryModule,
    CatalogModule,
    CartModule,
    CouponsModule,
    CustomersModule,
    OrdersModule,
    RefundsModule,
    PaymentsModule,
    AddressesModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
