import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';
import { LeadsController } from './leads.controller.js';
import { LeadsService } from './leads.service.js';
import { ContactsRepository } from './repositories/contacts.repository.js';
import { CustomerNotesRepository } from './repositories/customer-notes.repository.js';
import { CustomersRepository } from './repositories/customers.repository.js';
import { LeadsRepository } from './repositories/leads.repository.js';

@Module({
  imports: [CommonGuardsModule, AuditModule],
  controllers: [LeadsController, CustomersController],
  providers: [
    LeadsService,
    CustomersService,
    LeadsRepository,
    CustomersRepository,
    ContactsRepository,
    CustomerNotesRepository,
  ],
  // CustomersService is used by sales/quotations (Step 8) to validate a
  // quotation's customerId and read the recipient email for the send flow --
  // CLAUDE.md rule 1: cross-module access goes through a service, never a
  // repository.
  exports: [CustomersService],
})
export class CrmModule {}
