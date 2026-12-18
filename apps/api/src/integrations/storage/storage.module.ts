import { Module } from '@nestjs/common';
import type { StorageDriver } from './storage.types';
import { StorageService, STORAGE_DRIVER, createStorageDriverFromEnv } from './storage.service';
import { UploadsController } from './uploads.controller';

@Module({
  providers: [
    {
      provide: STORAGE_DRIVER,
      useFactory: createStorageDriverFromEnv,
    },
    {
      provide: StorageService,
      useFactory: (driver: StorageDriver) => new StorageService(driver),
      inject: [STORAGE_DRIVER],
    },
  ],
  controllers: [UploadsController],
  exports: [StorageService],
})
export class StorageModule {}
