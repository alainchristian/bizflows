import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { AuditLog } from '../entities/audit-log.entity.js';

/**
 * Deliberately exposes only `create` (inherited) -- no update/delete
 * method exists here on top of the database trigger that rejects them
 * outright, per the append-only design (see AuditLog's doc comment).
 */
@Injectable()
export class AuditLogsRepository extends TenantScopedRepository<AuditLog> {
  constructor(tenantContext: TenantContextStore) {
    super(AuditLog, tenantContext);
  }
}
