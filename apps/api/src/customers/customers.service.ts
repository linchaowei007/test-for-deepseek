import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  listCustomers(): Promise<Array<{ id: string; nickname: string | null; createdAt: Date }>> {
    return this.prisma.customer.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { id: true, nickname: true, createdAt: true },
    });
  }
}
