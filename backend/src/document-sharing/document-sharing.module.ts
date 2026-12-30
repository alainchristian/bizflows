import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { StorageModule } from '../common/storage/storage.module.js';
import { CrmModule } from '../crm/crm.module.js';
import { InvoicingModule } from '../invoicing/invoicing.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { DocumentShareLinksController } from './document-share-links.controller.js';
import { DocumentShareLinksService } from './document-share-links.service.js';
import { PublicDocumentsController } from './public-documents.controller.js';
import { DocumentShareLinksRepository } from './repositories/document-share-links.repository.js';

@Module({
  imports: [
    AuditModule,
    CommonGuardsModule,
    CrmModule,
    InvoicingModule,
    OrganizationsModule,
    SalesModule,
    StorageModule,
  ],
  controllers: [DocumentShareLinksController, PublicDocumentsController],
  providers: [DocumentShareLinksService, DocumentShareLinksRepository],
  exports: [DocumentShareLinksService],
})
export class DocumentSharingModule {}
