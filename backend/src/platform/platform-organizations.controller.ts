import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentPlatformUser } from './decorators/current-platform-user.decorator.js';
import { RequirePlatformPermission } from './decorators/require-platform-permission.decorator.js';
import { CancelSubscriptionPaymentDto } from './dto/cancel-subscription-payment.dto.js';
import { PlatformOrganizationsQueryDto } from './dto/platform-organizations-query.dto.js';
import { RecordSubscriptionPaymentDto } from './dto/record-subscription-payment.dto.js';
import { SuspendOrganizationDto } from './dto/suspend-organization.dto.js';
import type { PlatformUser } from './entities/platform-user.entity.js';
import { PlatformAuthGuard } from './guards/platform-auth.guard.js';
import { PlatformPermissionGuard } from './guards/platform-permission.guard.js';
import { PlatformOrganizationsService } from './platform-organizations.service.js';
import { PlatformPermission } from './platform-permission.enum.js';

@Controller('platform/organizations')
@UseGuards(PlatformAuthGuard, PlatformPermissionGuard)
export class PlatformOrganizationsController {
  constructor(
    private readonly platformOrganizationsService: PlatformOrganizationsService,
  ) {}

  @RequirePlatformPermission(PlatformPermission.PLATFORM_ORGANIZATIONS_READ)
  @Get()
  list(@Query() query: PlatformOrganizationsQueryDto) {
    return this.platformOrganizationsService.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
    });
  }

  @RequirePlatformPermission(PlatformPermission.PLATFORM_ORGANIZATIONS_READ)
  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.platformOrganizationsService.findById(id);
  }

  @RequirePlatformPermission(PlatformPermission.PLATFORM_ORGANIZATIONS_MANAGE)
  @Post(':id/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendOrganizationDto,
    @CurrentPlatformUser() user: PlatformUser,
    @Req() req: Request,
  ) {
    return this.platformOrganizationsService.suspend(id, dto.reason, user.id, req.ip ?? null);
  }

  @RequirePlatformPermission(PlatformPermission.PLATFORM_ORGANIZATIONS_MANAGE)
  @Post(':id/reactivate')
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPlatformUser() user: PlatformUser,
    @Req() req: Request,
  ) {
    return this.platformOrganizationsService.reactivate(id, user.id, req.ip ?? null);
  }

  @RequirePlatformPermission(PlatformPermission.PLATFORM_BILLING_RECORD)
  @Post(':id/payments')
  @HttpCode(HttpStatus.CREATED)
  recordPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordSubscriptionPaymentDto,
    @CurrentPlatformUser() user: PlatformUser,
    @Req() req: Request,
  ) {
    return this.platformOrganizationsService.recordPayment(id, dto, user.id, req.ip ?? null);
  }

  @RequirePlatformPermission(PlatformPermission.PLATFORM_BILLING_RECORD)
  @Post(':id/payments/:paymentId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() dto: CancelSubscriptionPaymentDto,
    @CurrentPlatformUser() user: PlatformUser,
    @Req() req: Request,
  ) {
    return this.platformOrganizationsService.cancelPayment(
      id,
      paymentId,
      dto.reason,
      user.id,
      req.ip ?? null,
    );
  }
}
