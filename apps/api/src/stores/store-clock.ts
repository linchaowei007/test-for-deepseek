import { Injectable } from '@nestjs/common';

@Injectable()
export class StoreClock {
  now(): Date {
    return new Date();
  }
}
