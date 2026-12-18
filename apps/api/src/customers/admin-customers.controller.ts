import { Controller, Get, UseGuards } from '@nestjs/common';
import { AdminRoles } from '../auth/admin-role.decorator';
import { AdminRolesGuard } from '../auth/admin-roles.guard';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { CustomersService } from './customers.service';

@Controller('admin/customers')
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles('ADMIN')
export class AdminCustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  listCustomers(): ReturnType<CustomersService['listCustomers']> {
    return this.customersService.listCustomers();
  }
}
