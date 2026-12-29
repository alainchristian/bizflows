import { Injectable } from '@nestjs/common';
import { PlatformAuditLog } from './entities/platform-audit-log.entity.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';

export interface RecordPlatformAuditInput {
  actorPlatformUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
}

@Injectable()
export class PlatformAuditService {
  constructor(private readonly platformDataSource: PlatformDataSourceService) {}

  async record(input: RecordPlatformAuditInput): Promise<PlatformAuditLog> {
    const repo = this.platformDataSource.getRepository(PlatformAuditLog);
    const entry = repo.create({
      actorPlatformUserId: input.actorPlatformUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? null,
      ip: input.ip ?? null,
    });
    return repo.save(entry);
  }

  async list(page = 1, pageSize = 25): Promise<{
    data: PlatformAuditLog[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }> {
    const repo = this.platformDataSource.getRepository(PlatformAuditLog);
    const [data, total] = await repo.findAndCount({
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    return {
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      },
    };
  }
}
