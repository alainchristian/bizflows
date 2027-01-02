import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { EmailModule } from '../common/email/email.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { MembershipsModule } from '../common/memberships/memberships.module.js';
import { PdfModule } from '../common/pdf/pdf.module.js';
import { StorageModule } from '../common/storage/storage.module.js';
import { CrmModule } from '../crm/crm.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { CatalogItemsController } from './catalog-items.controller.js';
import { CatalogItemsService } from './catalog-items.service.js';
import { CatalogItemsRepository } from './repositories/catalog-items.repository.js';
import { TaxRulesRepository } from './repositories/tax-rules.repository.js';
import { QuotationItemsRepository } from './quotations/repositories/quotation-items.repository.js';
import { QuotationsRepository } from './quotations/repositories/quotations.repository.js';
import { QuotationsController } from './quotations/quotations.controller.js';
import { QuotationsService } from './quotations/quotations.service.js';
import { TaxCalculationService } from './tax-calculation.service.js';
import { TaxRulesController } from './tax-rules.controller.js';
import { TaxRulesService } from './tax-rules.service.js';

@Module({
  imports: [
    AuditModule,
    CommonGuardsModule,
    MembershipsModule,
    CrmModule,
    OrganizationsModule,
    StorageModule,
    EmailModule,
    PdfModule,
  ],
  controllers: [CatalogItemsController, TaxRulesController, QuotationsController],
  providers: [
    CatalogItemsService,
    CatalogItemsRepository,
    TaxRulesService,
    TaxRulesRepository,
    TaxCalculationService,
    QuotationsService,
    QuotationsRepository,
    QuotationItemsRepository,
  ],
  // TaxCalculationService is pure domain logic meant to be called directly
  // by the quotations/invoicing services -- exported so that cross-module
  // dependency is just a normal Nest import, not a re-implementation.
  // CatalogItemsService/TaxRulesService/QuotationsService are exported for
  // InvoicingModule (Step 9): standalone invoices resolve line items the
  // same way quotations do, and quotation-to-invoice conversion reads an
  // accepted quotation's already-snapshotted items via QuotationsService
  // (never its repository, per CLAUDE.md rule 1).
  exports: [TaxCalculationService, CatalogItemsService, TaxRulesService, QuotationsService],
})
export class SalesModule {}
