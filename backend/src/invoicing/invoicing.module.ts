import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuditModule } from '../audit/audit.module.js';
import { EmailModule } from '../common/email/email.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { PdfModule } from '../common/pdf/pdf.module.js';
import { StorageModule } from '../common/storage/storage.module.js';
import { SystemDataSourceModule } from '../common/database/system-data-source.module.js';
import { CrmModule } from '../crm/crm.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { PaymentsReadModule } from '../payments/payments-read.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { CreditNotesController } from './credit-notes.controller.js';
import { CreditNotesService } from './credit-notes.service.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';
import { OverdueInvoicesProcessor } from './jobs/overdue-invoices.processor.js';
import { OVERDUE_INVOICES_QUEUE } from './jobs/overdue-invoices.processor.js';
import { OverdueInvoicesScheduler } from './jobs/overdue-invoices.scheduler.js';
import { OverdueInvoicesService } from './jobs/overdue-invoices.service.js';
import { CreditNotesRepository } from './repositories/credit-notes.repository.js';
import { InvoiceItemsRepository } from './repositories/invoice-items.repository.js';
import { InvoicesRepository } from './repositories/invoices.repository.js';

@Module({
  imports: [
    CommonGuardsModule,
    CrmModule,
    OrganizationsModule,
    PaymentsReadModule,
    SalesModule,
    StorageModule,
    EmailModule,
    PdfModule,
    AuditModule,
    SystemDataSourceModule,
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: { url: config.get<string>('REDIS_URL') },
      }),
    }),
    BullModule.registerQueue({ name: OVERDUE_INVOICES_QUEUE }),
  ],
  controllers: [InvoicesController, CreditNotesController],
  providers: [
    InvoicesService,
    InvoicesRepository,
    InvoiceItemsRepository,
    CreditNotesService,
    CreditNotesRepository,
    OverdueInvoicesService,
    OverdueInvoicesProcessor,
    OverdueInvoicesScheduler,
  ],
  exports: [InvoicesService],
})
export class InvoicingModule {}
