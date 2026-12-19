import 'reflect-metadata';
import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { OrdersController } from './orders.controller';

describe('OrdersController', () => {
  it('returns HTTP 200 for confirm receipt', () => {
    expect(
      Reflect.getMetadata(HTTP_CODE_METADATA, OrdersController.prototype.confirmReceipt),
    ).toBe(HttpStatus.OK);
  });
});
