import { Controller, Get, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { CustomersService } from './customers.service';

@Controller('admin/customers')
@UseGuards(AdminAuthGuard)
export class AdminCustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  listCustomers(): ReturnType<CustomersService['listCustomers']> {
    return this.customersService.listCustomers();
  }
}
