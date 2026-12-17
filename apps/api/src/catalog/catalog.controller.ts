import { Controller, Get, Param } from '@nestjs/common';
import { CatalogService } from './catalog.service';

@Controller('stores/:storeId/products')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  listProducts(@Param('storeId') storeId: string): ReturnType<CatalogService['listStorefrontProducts']> {
    return this.catalogService.listStorefrontProducts(storeId);
  }
}
