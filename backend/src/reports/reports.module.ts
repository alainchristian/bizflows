import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { ExpensesModule } from '../expenses/expenses.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { ReportsController } from './reports.controller.js';
import {
  DEFAULT_REPORTS_EXPORT_MAX_ROWS,
  REPORTS_EXPORT_MAX_ROWS,
  ReportsExportService,
} from './reports-export.service.js';
import { ReportsService } from './reports.service.js';
import { ReportsRepository } from './repositories/reports.repository.js';

@Module({
  imports: [OrganizationsModule, CommonGuardsModule, AuditModule, ExpensesModule],
  controllers: [ReportsController],
  providers: [
    ReportsRepository,
    ReportsService,
    ReportsExportService,
    { provide: REPORTS_EXPORT_MAX_ROWS, useValue: DEFAULT_REPORTS_EXPORT_MAX_ROWS },
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
