import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { hasValidCurrencyDecimals } from '../common/intl/reference-data.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { PaymentTotalsService } from '../payments/payment-totals.service.js';
import { CreateCreditNoteDto } from './dto/create-credit-note.dto.js';
import { CreditNote } from './entities/credit-note.entity.js';
import { computeBalanceDue } from './invoice-balance.js';
import { InvoiceStatus } from './invoice-status.enum.js';
import { InvoicesService } from './invoices.service.js';
import { InvoicesRepository } from './repositories/invoices.repository.js';
import { CreditNotesRepository } from './repositories/credit-notes.repository.js';

@Injectable()
export class CreditNotesService {
  constructor(
    private readonly creditNotesRepository: CreditNotesRepository,
    private readonly invoicesRepository: InvoicesRepository,
    private readonly invoicesService: InvoicesService,
    private readonly paymentTotalsService: PaymentTotalsService,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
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
   * Issues a credit note against an issued (non-draft, non-void) invoice.
   * Acquires a row-level `FOR UPDATE` lock on the parent invoice so concurrent
   * credit notes / payments serialize and can never exceed `balanceDue`.
   * Reconciles the invoice status (`balanceDue === 0` -> `paid`).
   */
  async create(
    invoiceId: string,
    dto: CreateCreditNoteDto,
    actorUserId: string,
  ): Promise<CreditNote> {
    const invoice = await this.invoicesRepository.findByIdForUpdate(invoiceId);
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    if (invoice.status === InvoiceStatus.DRAFT || invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException(
        `Cannot issue a credit note against a "${invoice.status}" invoice`,
      );
    }
    if (!hasValidCurrencyDecimals(dto.amount, invoice.currencyCode)) {
      throw new BadRequestException(
        `${invoice.currencyCode} uses whole amounts only (no decimal places)`,
      );
    }

    const creditedAmount = await this.creditNotesRepository.sumForInvoice(invoice.id);
    const paidAmount = await this.paymentTotalsService.getCompletedPaidAmountForInvoice(invoice.id);
    const balanceDue = computeBalanceDue(invoice.totalAmount, creditedAmount, paidAmount);

    if (dto.amount > balanceDue) {
      throw new BadRequestException(
        `Credit note amount (${dto.amount}) exceeds current balance due (${balanceDue})`,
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

    await this.invoicesService.reconcileInvoiceStatus(
      invoice.id,
      creditedAmount + dto.amount,
      paidAmount,
      actorUserId,
    );

    return creditNote;
  }
}
