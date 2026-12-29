import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { ReportsCacheService } from '../common/cache/reports-cache.service.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { CreateCreditNoteDto } from './dto/create-credit-note.dto.js';
import { CreditNote } from './entities/credit-note.entity.js';
import { InvoicesRepository } from './repositories/invoices.repository.js';
import { CreditNotesRepository } from './repositories/credit-notes.repository.js';

@Injectable()
export class CreditNotesService {
  constructor(
    private readonly creditNotesRepository: CreditNotesRepository,
    private readonly invoicesRepository: InvoicesRepository,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
    @Optional() private readonly reportsCache?: ReportsCacheService,
  ) {}

  listForInvoice(invoiceId: string): Promise<CreditNote[]> {
    return this.creditNotesRepository.listForInvoice(invoiceId);
  }

  async findById(id: string): Promise<CreditNote> {
    const creditNote = await this.creditNotesRepository.findByIdInCurrentOrganization(id);
    if (!creditNote) {
      throw new NotFoundException('Credit note not found');
    }
    return creditNote;
  }

  /**
   * A credit note is a distinct document referencing the invoice, never a
   * mutation of the invoice's own line items -- the invoice this
   * references is read but never written here, so it stays an unaltered
   * historical record (see CreditNote's own doc comment and
   * docs/architecture/invoicing.md).
   */
  async create(
    invoiceId: string,
    dto: CreateCreditNoteDto,
    actorUserId: string,
  ): Promise<CreditNote> {
    const invoice = await this.invoicesRepository.findByIdInCurrentOrganization(invoiceId);
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    if (dto.amount > invoice.totalAmount) {
      throw new BadRequestException(
        `Credit note amount (${dto.amount}) cannot exceed the invoice's total (${invoice.totalAmount})`,
      );
    }

    const number = await this.organizationsService.reserveNextCreditNoteNumber();

    const creditNote = await this.creditNotesRepository.create({
      invoiceId,
      number,
      currencyCode: invoice.currencyCode,
      amount: dto.amount,
      reason: dto.reason,
    });

    await this.auditService.record({
      actorUserId,
      action: 'credit_note.created',
      entityType: 'credit_note',
      entityId: creditNote.id,
      oldValue: null,
      newValue: { invoiceId, amount: dto.amount, reason: dto.reason },
    });

    await this.reportsCache?.invalidateOrganization(invoice.organizationId);
    return creditNote;
  }
}
