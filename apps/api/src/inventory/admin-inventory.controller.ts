import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { InventoryService } from './inventory.service';

const setStockSchema = z.strictObject({
  storeId: z.string().min(1),
  skuId: z.string().min(1),
  stock: z.number().int().min(0),
});

type SetStockDto = z.infer<typeof setStockSchema>;

@Controller('admin/inventories')
@UseGuards(AdminAuthGuard)
export class AdminInventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Put()
  setStock(
    @Body(new ZodValidationPipe(setStockSchema)) body: SetStockDto,
  ): Promise<{ stock: number; reserved: number }> {
    return this.inventoryService.updateStock(body.storeId, body.skuId, body.stock);
  }
}
