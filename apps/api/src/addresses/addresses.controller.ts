import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CustomerAuthGuard } from '../auth/customer-auth.guard';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TencentMapService, type ReverseGeocodeResult } from '../integrations/tencent-map/tencent-map.service';
import {
  createAddressSchema,
  reverseGeocodeSchema,
  updateAddressSchema,
  type CreateAddressDto,
  type ReverseGeocodeDto,
  type UpdateAddressDto,
} from './address.schema';
import { AddressesService } from './addresses.service';

@Controller('addresses')
@UseGuards(CustomerAuthGuard)
export class AddressesController {
  constructor(private readonly addressesService: AddressesService) {}

  @Get()
  listAddresses(
    @CurrentCustomer() customerId: string,
  ): ReturnType<AddressesService['listAddresses']> {
    return this.addressesService.listAddresses(customerId);
  }

  @Post()
  createAddress(
    @CurrentCustomer() customerId: string,
    @Body(new ZodValidationPipe(createAddressSchema)) body: CreateAddressDto,
  ): ReturnType<AddressesService['createAddress']> {
    return this.addressesService.createAddress(customerId, body);
  }

  @Get(':addressId')
  getAddress(
    @CurrentCustomer() customerId: string,
    @Param('addressId') addressId: string,
  ): ReturnType<AddressesService['getAddress']> {
    return this.addressesService.getAddress(customerId, addressId);
  }

  @Patch(':addressId')
  updateAddress(
    @CurrentCustomer() customerId: string,
    @Param('addressId') addressId: string,
    @Body(new ZodValidationPipe(updateAddressSchema)) body: UpdateAddressDto,
  ): ReturnType<AddressesService['updateAddress']> {
    return this.addressesService.updateAddress(customerId, addressId, body);
  }

  @Delete(':addressId')
  deleteAddress(
    @CurrentCustomer() customerId: string,
    @Param('addressId') addressId: string,
  ): ReturnType<AddressesService['deleteAddress']> {
    return this.addressesService.deleteAddress(customerId, addressId);
  }

  @Post(':addressId/default')
  setDefaultAddress(
    @CurrentCustomer() customerId: string,
    @Param('addressId') addressId: string,
  ): ReturnType<AddressesService['setDefaultAddress']> {
    return this.addressesService.setDefaultAddress(customerId, addressId);
  }
}

@Controller('geo')
@UseGuards(CustomerAuthGuard)
export class GeoController {
  constructor(private readonly tencentMapService: TencentMapService) {}

  @Post('reverse')
  reverseGeocode(
    @Body(new ZodValidationPipe(reverseGeocodeSchema)) body: ReverseGeocodeDto,
  ): Promise<ReverseGeocodeResult> {
    return this.tencentMapService.reverseGeocode(body.latitude, body.longitude);
  }
}
