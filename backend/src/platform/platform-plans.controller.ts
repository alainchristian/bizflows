import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentPlatformUser } from './decorators/current-platform-user.decorator.js';
import { RequirePlatformPermission } from './decorators/require-platform-permission.decorator.js';
import { UpdatePlatformPlanDto } from './dto/update-platform-plan.dto.js';
import type { PlatformUser } from './entities/platform-user.entity.js';
import { PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformPermissionGuard } from './guards/platform-permission.guard.js';
import { PlatformPermission } from './platform-permission.enum.js';
import { PlatformPlansService } from './platform-plans.service.js';

@Controller('platform/plans')
@UseGuards(PlatformAuthGuard, PlatformPermissionGuard)
export class PlatformPlansController {
  constructor(private readonly platformPlansService: PlatformPlansService) {}

  @RequirePlatformPermission(PlatformPermission.PLATFORM_PLANS_MANAGE)
  @Get()
  list() {
    return this.platformPlansService.list();
  }

  @RequirePlatformPermission(PlatformPermission.PLATFORM_PLANS_MANAGE)
  @Patch(':code')
  update(
    @Param('code') code: string,
    @Body() dto: UpdatePlatformPlanDto,
    @CurrentPlatformUser() user: PlatformUser,
    @Req() req: Request,
  ) {
    return this.platformPlansService.update(code, dto, user.id, req.ip ?? null);
  }
}
