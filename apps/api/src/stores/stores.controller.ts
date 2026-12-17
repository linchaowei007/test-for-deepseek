import { Controller, Get, Param } from '@nestjs/common';
import { StoresService } from './stores.service';

@Controller('stores')
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Get(':storeId')
  getStore(@Param('storeId') storeId: string): ReturnType<StoresService['getStore']> {
    return this.storesService.getStore(storeId);
  }
}
