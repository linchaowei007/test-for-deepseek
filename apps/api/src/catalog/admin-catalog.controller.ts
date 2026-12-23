import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { PricingMode, ProductStatus, SkuStatus } from '@prisma/client';
import { z } from 'zod';
import { AdminRoles } from '../auth/admin-role.decorator';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CatalogService } from './catalog.service';

const listProductsQuerySchema = z.object({
  storeId: z.string().min(1),
});

type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;

const imageObjectKeysSchema = z
  .array(z.string().trim().min(1).max(200))
  .max(9)
  .refine((keys) => new Set(keys).size === keys.length, { message: '图片列表包含重复图片' });

const createProductSchema = z.strictObject({
  storeId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  categoryId: z.string().trim().min(1).max(100).nullable().optional(),
  imageObjectKeys: imageObjectKeysSchema.optional(),
  skus: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(100),
        priceCents: z.number().int().min(0).max(10_000_000),
        pricingMode: z.enum(['PIECE', 'WEIGHT']).optional(),
        stock: z.number().int().min(0).max(1_000_000),
      }),
    )
    .min(1)
    .max(50),
});

type CreateProductDto = z.infer<typeof createProductSchema>;

const updateProductSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    categoryId: z.string().trim().min(1).max(100).nullable().optional(),
    status: z.enum(['ON_SALE', 'OFF_SALE']).optional(),
    imageObjectKeys: imageObjectKeysSchema.optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.categoryId !== undefined ||
      value.status !== undefined ||
      value.imageObjectKeys !== undefined,
    { message: '至少提供一个需要更新的字段' },
  );

type UpdateProductDto = z.infer<typeof updateProductSchema>;

const createCategorySchema = z.strictObject({
  name: z.string().trim().min(1).max(50),
  sortOrder: z.number().int().min(-999_999).max(999_999).optional(),
  enabled: z.boolean().optional(),
});

type CreateCategoryDto = z.infer<typeof createCategorySchema>;

const updateCategorySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(50).optional(),
    sortOrder: z.number().int().min(-999_999).max(999_999).optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.sortOrder !== undefined ||
      value.enabled !== undefined,
    { message: '至少提供一个需要更新的字段' },
  );

type UpdateCategoryDto = z.infer<typeof updateCategorySchema>;

const uploadImageSchema = z.strictObject({
  data: z.string().min(1),
});

type UploadImageDto = z.infer<typeof uploadImageSchema>;

const discardImagesSchema = z.strictObject({
  objectKeys: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(20)
    .refine((keys) => new Set(keys).size === keys.length, { message: '图片列表包含重复图片' }),
});

type DiscardImagesDto = z.infer<typeof discardImagesSchema>;

const updateSkuSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    priceCents: z.number().int().min(0).max(10_000_000).optional(),
    pricingMode: z.enum(['PIECE', 'WEIGHT']).optional(),
    status: z.enum(['ON_SALE', 'OFF_SALE']).optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.priceCents !== undefined ||
      value.pricingMode !== undefined ||
      value.status !== undefined,
    { message: '至少提供一个需要更新的字段' },
  );

type UpdateSkuDto = z.infer<typeof updateSkuSchema>;

@Controller('admin')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
export class AdminCatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('products')
  @AdminRoles('ADMIN', 'STAFF')
  listProducts(
    @Query(new ZodValidationPipe(listProductsQuerySchema)) query: ListProductsQuery,
  ): ReturnType<CatalogService['listAdminProducts']> {
    return this.catalogService.listAdminProducts(query.storeId);
  }

  @Get('categories')
  @AdminRoles('ADMIN')
  listCategories(): ReturnType<CatalogService['listAdminCategories']> {
    return this.catalogService.listAdminCategories();
  }

  @Post('categories')
  @AdminRoles('ADMIN')
  createCategory(
    @Body(new ZodValidationPipe(createCategorySchema)) body: CreateCategoryDto,
  ): ReturnType<CatalogService['createCategory']> {
    return this.catalogService.createCategory(body);
  }

  @Patch('categories/:categoryId')
  @AdminRoles('ADMIN')
  updateCategory(
    @Param('categoryId') categoryId: string,
    @Body(new ZodValidationPipe(updateCategorySchema)) body: UpdateCategoryDto,
  ): ReturnType<CatalogService['updateCategory']> {
    return this.catalogService.updateCategory(categoryId, body);
  }

  @Delete('categories/:categoryId')
  @AdminRoles('ADMIN')
  deleteCategory(
    @Param('categoryId') categoryId: string,
  ): ReturnType<CatalogService['deleteCategory']> {
    return this.catalogService.deleteCategory(categoryId);
  }

  @Post('products')
  @AdminRoles('ADMIN')
  createProduct(
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductDto,
  ): ReturnType<CatalogService['createProduct']> {
    return this.catalogService.createProduct(body);
  }

  @Patch('products/:productId')
  @AdminRoles('ADMIN')
  updateProduct(
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductDto,
  ): ReturnType<CatalogService['updateProduct']> {
    return this.catalogService.updateProduct(productId, {
      ...body,
      status: body.status as ProductStatus | undefined,
    });
  }

  @Post('uploads/images')
  @AdminRoles('ADMIN')
  uploadImage(
    @Body(new ZodValidationPipe(uploadImageSchema)) body: UploadImageDto,
  ): ReturnType<CatalogService['uploadImage']> {
    return this.catalogService.uploadImage(body.data);
  }

  @Delete('uploads/images')
  @AdminRoles('ADMIN')
  discardImages(
    @Body(new ZodValidationPipe(discardImagesSchema)) body: DiscardImagesDto,
  ): ReturnType<CatalogService['discardUploadedImages']> {
    return this.catalogService.discardUploadedImages(body.objectKeys);
  }

  @Patch('skus/:skuId')
  @AdminRoles('ADMIN')
  updateSku(
    @Param('skuId') skuId: string,
    @Body(new ZodValidationPipe(updateSkuSchema)) body: UpdateSkuDto,
  ): ReturnType<CatalogService['updateSku']> {
    return this.catalogService.updateSku(skuId, {
      ...body,
      pricingMode: body.pricingMode as PricingMode | undefined,
      status: body.status as SkuStatus | undefined,
    });
  }
}
