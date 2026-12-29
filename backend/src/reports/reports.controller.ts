import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import { ReportQueryDto } from './dto/report-query.dto.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('overview')
  @RequirePermission(Permission.REPORTS_VIEW)
  getOverview(@Query() query: ReportQueryDto) {
    return this.reportsService.getOverview(query);
  }

  @Get('revenue')
  @RequirePermission(Permission.REPORTS_VIEW)
  getRevenue(@Query() query: ReportQueryDto) {
    return this.reportsService.getRevenue(query);
  }

  @Get('collections')
  @RequirePermission(Permission.REPORTS_VIEW)
  getCollections(@Query() query: ReportQueryDto) {
    return this.reportsService.getCollections(query);
  }

  @Get('receivables')
  @RequirePermission(Permission.REPORTS_VIEW)
  getReceivables(@Query() query: ReportQueryDto) {
    return this.reportsService.getReceivables(query);
  }

  @Get('receivables/aging')
  @RequirePermission(Permission.REPORTS_VIEW)
  getReceivablesAging(@Query() query: ReportQueryDto) {
    return this.reportsService.getReceivablesAging(query);
  }

  @Get('customers')
  @RequirePermission(Permission.REPORTS_VIEW)
  getCustomers(@Query() query: ReportQueryDto) {
    return this.reportsService.getCustomerPerformance(query);
  }

  @Get('taxes')
  @RequirePermission(Permission.REPORTS_VIEW)
  getTaxes(@Query() query: ReportQueryDto) {
    return this.reportsService.getTaxes(query);
  }
}
