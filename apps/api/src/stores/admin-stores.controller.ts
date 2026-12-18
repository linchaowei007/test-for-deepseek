import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminRoles } from '../auth/admin-role.decorator';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { StoresService } from './stores.service';

const updateStoreSchema = z
  .strictObject({
    isOpen: z.boolean().optional(),
    deliveryRadiusKm: z.number().positive().max(100).optional(),
  })
  .refine((value) => value.isOpen !== undefined || value.deliveryRadiusKm !== undefined, {
    message: '至少提供一个需要更新的字段',
  });

type UpdateStoreDto = z.infer<typeof updateStoreSchema>;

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
