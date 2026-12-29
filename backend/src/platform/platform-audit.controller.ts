import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { RequirePlatformPermission } from './decorators/require-platform-permission.decorator.js';
import { PlatformAuditLogsQueryDto } from './dto/platform-audit-logs-query.dto.js';
import { PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformPermissionGuard } from './guards/platform-permission.guard.js';
import { PlatformAuditService } from './platform-audit.service.js';
import { PlatformPermission } from './platform-permission.enum.js';

@Controller('platform/audit-logs')
@UseGuards(PlatformAuthGuard, PlatformPermissionGuard)
export class PlatformAuditController {
  constructor(private readonly platformAuditService: PlatformAuditService) {}

  @RequirePlatformPermission(PlatformPermission.PLATFORM_AUDIT_LOGS_VIEW)
  @Get()
  list(@Query() query: PlatformAuditLogsQueryDto) {
    return this.platformAuditService.list(query.page ?? 1, query.pageSize ?? 25);
  }
}
