import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { BUSINESS_TIME_PATTERN } from '@supermarket/shared';
import { AdminRoles } from '../auth/admin-role.decorator';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { StoresService } from './stores.service';

const businessTimeSchema = z
  .string()
  .regex(BUSINESS_TIME_PATTERN, '营业时间格式必须为 HH:mm')
  .nullable();

export const updateStoreSchema = z
  .strictObject({
    isOpen: z.boolean().optional(),
    deliveryRadiusKm: z.number().positive().max(100).optional(),
    openTime: businessTimeSchema.optional(),
    closeTime: businessTimeSchema.optional(),
  })
  .superRefine((value, context) => {
    const hasOpenTime = value.openTime !== undefined;
    const hasCloseTime = value.closeTime !== undefined;
    if (hasOpenTime !== hasCloseTime) {
      context.addIssue({
        code: 'custom',
        message: '营业开始和结束时间必须同时提供',
        path: ['openTime'],
      });
      return;
    }
    if (hasOpenTime) {
      const openTime = value.openTime ?? null;
      const closeTime = value.closeTime ?? null;
      if ((openTime === null) !== (closeTime === null)) {
        context.addIssue({
          code: 'custom',
          message: '营业开始和结束时间必须同时为空或同时填写',
          path: ['openTime'],
        });
      } else if (openTime !== null && closeTime !== null && openTime === closeTime) {
        context.addIssue({
          code: 'custom',
          message: '营业开始和结束时间不能相同',
          path: ['openTime'],
        });
      }
    }
  })
  .refine(
    (value) =>
      value.isOpen !== undefined ||
      value.deliveryRadiusKm !== undefined ||
      value.openTime !== undefined ||
      value.closeTime !== undefined,
    { message: '至少提供一个需要更新的字段' },
  );

export type UpdateStoreDto = z.infer<typeof updateStoreSchema>;

@Controller('admin/stores')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
export class AdminStoresController {
  constructor(private readonly storesService: StoresService) {}

  @Get()
  @AdminRoles('ADMIN', 'STAFF')
  listStores(): ReturnType<StoresService['listStores']> {
    return this.storesService.listStores();
  }

  @Patch(':storeId')
  @AdminRoles('ADMIN')
  updateStore(
    @Param('storeId') storeId: string,
    @Body(new ZodValidationPipe(updateStoreSchema)) body: UpdateStoreDto,
  ): ReturnType<StoresService['updateStore']> {
    return this.storesService.updateStore(storeId, body);
  }
}
