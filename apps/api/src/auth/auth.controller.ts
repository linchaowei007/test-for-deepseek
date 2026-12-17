import { Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';

const devLoginSchema = z.object({
  nickname: z.string().trim().min(1).max(50).optional(),
});

type DevLoginDto = z.infer<typeof devLoginSchema>;

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('dev-login')
  devLogin(@Body(new ZodValidationPipe(devLoginSchema)) body: DevLoginDto): Promise<{
    token: string;
    customer: { id: string; nickname: string | null };
  }> {
    return this.authService.devLogin(body.nickname);
  }
}
