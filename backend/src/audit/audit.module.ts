import { Module } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { AuditLogsRepository } from './repositories/audit-logs.repository.js';

@Module({
  providers: [AuditService, AuditLogsRepository],
  exports: [AuditService],
})
export class AuditModule {}
