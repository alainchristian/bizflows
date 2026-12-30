import { Controller, Get, UseGuards } from '@nestjs/common';
import { RequirePlatformPermission } from './decorators/require-platform-permission.decorator.js';
import { PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformPermissionGuard } from './guards/platform-permission.guard.js';
import { PlatformOverviewService } from './platform-overview.service.js';
import { PlatformPermission } from './platform-permission.enum.js';

@Controller('platform/overview')
@UseGuards(PlatformAuthGuard, PlatformPermissionGuard)
export class PlatformOverviewController {
  constructor(private readonly platformOverviewService: PlatformOverviewService) {}

  @RequirePlatformPermission(PlatformPermission.PLATFORM_OVERVIEW_VIEW)
  @Get()
  getOverview() {
    return this.platformOverviewService.getOverview();
  }
}
