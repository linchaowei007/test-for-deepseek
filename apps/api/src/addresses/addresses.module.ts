import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TencentMapService } from '../integrations/tencent-map/tencent-map.service';
import { AddressesController, GeoController } from './addresses.controller';
import { AddressesService } from './addresses.service';

@Module({
  imports: [AuthModule],
  controllers: [AddressesController, GeoController],
  providers: [AddressesService, TencentMapService],
  exports: [AddressesService, TencentMapService],
})
export class AddressesModule {}
