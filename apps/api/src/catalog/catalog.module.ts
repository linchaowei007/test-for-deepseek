import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../integrations/storage/storage.module';
import { InventoryModule } from '../inventory/inventory.module';
import { AdminCatalogController } from './admin-catalog.controller';
import { CatalogController, StorefrontCategoriesController } from './catalog.controller';
import { CatalogService } from './catalog.service';

@Module({
  imports: [AuthModule, InventoryModule, StorageModule],
  controllers: [CatalogController, StorefrontCategoriesController, AdminCatalogController],
  providers: [CatalogService],
})
export class CatalogModule {}
