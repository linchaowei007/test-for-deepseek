import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminStoresController } from './admin-stores.controller';
import { StoresController } from './stores.controller';
import { StoresService } from './stores.service';
import { StoreClock } from './store-clock';

@Module({
  imports: [AuthModule],
  controllers: [StoresController, AdminStoresController],
  providers: [StoresService, StoreClock],
  exports: [StoresService, StoreClock],
})
export class StoresModule {}
