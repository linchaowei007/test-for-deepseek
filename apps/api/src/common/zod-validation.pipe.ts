import { Injectable, PipeTransform } from '@nestjs/common';
import { AppError, ErrorCode } from '@supermarket/shared';
import type { ZodType } from 'zod';

@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const message = result.error.issues
        .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
        .join('; ');
      throw new AppError(ErrorCode.VALIDATION_ERROR, message, 400);
    }
    return result.data;
  }
}
