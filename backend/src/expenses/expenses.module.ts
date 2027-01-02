import { forwardRef, Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { MembershipsModule } from '../common/memberships/memberships.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { ExpenseCategoriesService } from './expense-categories.service.js';
import { ExpensesController } from './expenses.controller.js';
import { ExpensesService } from './expenses.service.js';
import { ExpenseCategoriesRepository } from './repositories/expense-categories.repository.js';
import { ExpensesRepository } from './repositories/expenses.repository.js';

@Module({
  imports: [
    AuditModule,
    CommonGuardsModule,
    MembershipsModule,
    forwardRef(() => OrganizationsModule),
  ],
  controllers: [ExpensesController],
  providers: [
    ExpenseCategoriesRepository,
    ExpensesRepository,
    ExpenseCategoriesService,
    ExpensesService,
  ],
  exports: [ExpenseCategoriesService, ExpensesService],
})
export class ExpensesModule {}
