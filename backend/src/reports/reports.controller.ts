import { Controller, Get, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { OrganizationContextGuard } from '../common/guards/organization-context.guard.js';
import { PermissionGuard } from '../common/guards/permission.guard.js';
import { Permission } from '../common/permissions/permission.enum.js';
import type { JwtPayload } from '../common/types/jwt-payload.type.js';
import { ReportExportQueryDto } from './dto/report-export-query.dto.js';
import { ReportQueryDto } from './dto/report-query.dto.js';
import { ReportsExportService } from './reports-export.service.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly reportsExportService: ReportsExportService,
  ) {}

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

  @Get('expenses')
  @RequirePermission(Permission.REPORTS_VIEW)
  getExpenses(@Query() query: ReportQueryDto) {
    return this.reportsService.getExpenses(query);
  }

  @Get('export')
  @RequirePermission(Permission.REPORTS_EXPORT)
  async exportCsv(
    @Query() query: ReportExportQueryDto,
    @CurrentUser() user: JwtPayload,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { buffer, filename } = await this.reportsExportService.buildCsvExport(query, user.sub);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(buffer, {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
