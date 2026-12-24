import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async listLogs(params: {
    branchId?: string;
    actorId?: string;
    resourceType?: string;
    traceId?: string;
    from?: string;
    to?: string;
    page?: number;
    perPage?: number;
  }) {
    const page = Math.max(1, params.page || 1);
    const perPage = Math.min(100, Math.max(1, params.perPage || 25));

    const where = {
      ...(params.branchId ? { branchId: params.branchId } : {}),
      ...(params.actorId ? { actorId: params.actorId } : {}),
      ...(params.resourceType ? { resourceType: { contains: params.resourceType } } : {}),
      ...(params.traceId ? { traceId: params.traceId } : {}),
      ...(params.from || params.to
        ? {
            createdAt: {
              ...(params.from ? { gte: new Date(params.from) } : {}),
              ...(params.to ? { lte: new Date(params.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * perPage,
        take: perPage,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data: items,
      meta: {
        total,
        page,
        perPage,
        totalPages: Math.ceil(total / perPage),
      },
    };
  }

  async getById(id: string) {
    return this.prisma.auditLog.findUniqueOrThrow({ where: { id } });
  }
}
