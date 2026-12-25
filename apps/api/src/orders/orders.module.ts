import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CartModule } from '../cart/cart.module';
import { CouponsModule } from '../coupons/coupons.module';
import { CloudPrintService } from '../integrations/cloud-print/cloud-print.service';
import { DeliveryService } from '../integrations/delivery/delivery.service';
import { StorageModule } from '../integrations/storage/storage.module';
import { WechatSubscribeModule } from '../integrations/wechat-subscribe/wechat-subscribe.module';
import { InventoryModule } from '../inventory/inventory.module';
import { StoresModule } from '../stores/stores.module';
import { AdminOrdersController } from './admin-orders.controller';
import { OrderExpiryService } from './order-expiry.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [
    AuthModule,
    CartModule,
    InventoryModule,
    CouponsModule,
    StorageModule,
    StoresModule,
    WechatSubscribeModule,
  ],
  controllers: [OrdersController, AdminOrdersController],
  providers: [OrdersService, OrderExpiryService, CloudPrintService, DeliveryService],
  exports: [OrdersService],
})
export class OrdersModule {}
