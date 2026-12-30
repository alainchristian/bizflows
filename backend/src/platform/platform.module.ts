import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformPermissionGuard } from './guards/platform-permission.guard.js';
import { PlatformAuditController } from './platform-audit.controller.js';
import { PlatformAuditService } from './platform-audit.service.js';
import { PlatformAuthController } from './platform-auth.controller.js';
import { PlatformAuthService } from './platform-auth.service.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';
import { PlatformOrganizationsController } from './platform-organizations.controller.js';
import { PlatformOrganizationsService } from './platform-organizations.service.js';
import { PlatformOverviewController } from './platform-overview.controller.js';
import { PlatformOverviewService } from './platform-overview.service.js';
import { PlatformPlansController } from './platform-plans.controller.js';
import { PlatformPlansService } from './platform-plans.service.js';

/**
 * Isolated platform-administration module.
 *
 * Imports NO tenant business modules and uses its own `PlatformDataSourceService`
 * (`PLATFORM_DATABASE_URL` / `bizflow_platform`) and its own JWT secret + audience.
 */
@Module({
  imports: [JwtModule.register({})],
  controllers: [
    PlatformAuthController,
    PlatformAuditController,
    PlatformOrganizationsController,
    PlatformOverviewController,
    PlatformPlansController,
  ],
  providers: [
    PlatformDataSourceService,
    PlatformAuditService,
    PlatformAuthService,
    PlatformOrganizationsService,
    PlatformOverviewService,
    PlatformPlansService,
    PlatformAuthGuard,
    PlatformPermissionGuard,
  ],
})
export class PlatformModule {}
