import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CatalogService } from './catalog.service';

const listProductsQuerySchema = z.strictObject({
  categoryId: z.string().trim().min(1).max(100).optional(),
  keyword: z.string().trim().max(50).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;

@Controller('stores/:storeId/products')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  listProducts(
    @Param('storeId') storeId: string,
    @Query(new ZodValidationPipe(listProductsQuerySchema)) query: ListProductsQuery,
  ): ReturnType<CatalogService['listStorefrontProducts']> {
    return this.catalogService.listStorefrontProducts(storeId, query);
  }
}

@Controller('stores/:storeId/categories')
export class StorefrontCategoriesController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get()
  listCategories(
    @Param('storeId') storeId: string,
  ): ReturnType<CatalogService['listStorefrontCategories']> {
    return this.catalogService.listStorefrontCategories(storeId);
  }
}
