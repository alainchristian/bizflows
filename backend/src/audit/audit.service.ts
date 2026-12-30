import { Injectable } from '@nestjs/common';
import { AuditLog } from './entities/audit-log.entity.js';
import { AuditLogsRepository } from './repositories/audit-logs.repository.js';

export interface RecordAuditEntryInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
}

/**
 * The one way any other module writes to `audit_logs` during a normal
 * request (CLAUDE.md rule 1: cross-module access goes through a service).
 * Scoped to the current request's organization via the normal
 * `TenantScopedRepository` path -- this is NOT how the overdue-invoice
 * scheduled job writes its own audit entries (it has no per-request
 * tenant context at all), see jobs/overdue-invoices.service.ts and
 * docs/architecture/scheduled-jobs.md for that separate, system-role path.
 */
@Injectable()
export class AuditService {
  constructor(private readonly auditLogsRepository: AuditLogsRepository) {}

  record(input: RecordAuditEntryInput): Promise<AuditLog> {
    return this.auditLogsRepository.create({
      actorUserId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      oldValue: input.oldValue ?? null,
      newValue: input.newValue ?? null,
      ipAddress: null,
    });
  }
}
