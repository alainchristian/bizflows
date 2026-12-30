import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import { AllowWhenExpired } from '../common/subscription-state.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { CreateOrganizationDto } from './dto/create-organization.dto.js';
import { UpdateOrganizationSettingsDto } from './dto/update-organization-settings.dto.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  createOrganization(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateOrganizationDto,
  ) {
    return this.organizationsService.createOrganization(user.sub, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  listMyOrganizations(@CurrentUser() user: JwtPayload) {
    return this.organizationsService.listForUser(user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('can-create')
  canCreateOrganization() {
    return this.organizationsService.canCreateOrganization();
  }

  @UseGuards(JwtAuthGuard, OrganizationContextGuard)
  @Get('current')
  getCurrentOrganization() {
    return this.organizationsService.getCurrentOrganization();
  }

  @UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
  @RequirePermission(Permission.ORGANIZATIONS_SETTINGS_MANAGE)
  @Patch('current/settings')
  updateCurrentOrganizationSettings(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateOrganizationSettingsDto,
  ) {
    return this.organizationsService.updateCurrentOrganizationSettings(dto, user.sub);
  }

  @UseGuards(JwtAuthGuard, OrganizationContextGuard)
  @Get('current/billing')
  getCurrentOrganizationBilling(@CurrentUser() user: JwtPayload) {
    return this.organizationsService.getCurrentOrganizationBilling(user.sub);
  }

  @UseGuards(JwtAuthGuard, OrganizationContextGuard)
  @AllowWhenExpired()
  @Post('current/billing/choose-free')
  @HttpCode(HttpStatus.OK)
  chooseFreePlan(@CurrentUser() user: JwtPayload) {
    return this.organizationsService.chooseFreePlan(user.sub);
  }
}
