import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ResponseInterceptor } from './response.interceptor';

describe('ResponseInterceptor', () => {
  it('wraps handler data in the unified response envelope', async () => {
    const interceptor = new ResponseInterceptor<{ status: string }>();
    const next: CallHandler<{ status: string }> = { handle: () => of({ status: 'ok' }) };

    const result = await lastValueFrom(
      interceptor.intercept({} as ExecutionContext, next),
    );

    expect(result).toEqual({ code: 'OK', message: 'ok', data: { status: 'ok' } });
  });
});
