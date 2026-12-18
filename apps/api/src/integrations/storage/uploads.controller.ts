import { Controller, Get, Param, Res } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import type { Response } from 'express';
import { isAllowedImageKey, isSafeObjectKey } from './object-key';
import { StorageService } from './storage.service';

@Controller('uploads')
export class UploadsController {
  constructor(private readonly storageService: StorageService) {}

  @Get(':folder/:filename')
  async getUpload(
    @Param('folder') folder: string,
    @Param('filename') filename: string,
    @Res() response: Response,
  ): Promise<void> {
    const objectKey = `${folder}/${filename}`;
    if (!isSafeObjectKey(objectKey) || !isAllowedImageKey(objectKey)) {
      throw new AppError(ErrorCode.NOT_FOUND, '文件不存在', 404);
    }

    let stored;
    try {
      stored = await this.storageService.get(objectKey);
    } catch {
      stored = null;
    }
    if (!stored) {
      throw new AppError(ErrorCode.NOT_FOUND, '文件不存在', 404);
    }

    response.setHeader('Content-Type', stored.contentType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'public, max-age=86400');
    response.send(stored.data);
  }
}
