import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { CustomersService } from '../crm/customers.service.js';
import { DocumentEmailLimiterService } from '../common/email/document-email-limiter.service.js';
import { EMAIL_PROVIDER } from '../common/email/email-provider.interface.js';
import type { EmailProvider } from '../common/email/email-provider.interface.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { PaymentTotalsService } from '../payments/payment-totals.service.js';
import { PdfService } from '../common/pdf/pdf.service.js';
import { STORAGE_PROVIDER } from '../common/storage/storage-provider.interface.js';
import type { StorageProvider } from '../common/storage/storage-provider.interface.js';
import { CatalogItemsService } from '../sales/catalog-items.service.js';
import { QuotationsService } from '../sales/quotations/quotations.service.js';
import { QuotationStatus } from '../sales/quotations/quotation-status.enum.js';
import { TaxCalculationService } from '../sales/tax-calculation.service.js';
import type { TaxLineInput, TaxRuleInput } from '../sales/tax-calculation.types.js';
import { TaxRulesService } from '../sales/tax-rules.service.js';
import { ConvertQuotationDto } from './dto/convert-quotation.dto.js';
import { CreateInvoiceItemDto } from './dto/create-invoice-item.dto.js';
import { CreateInvoiceDto } from './dto/create-invoice.dto.js';
import { UpdateInvoiceDto } from './dto/update-invoice.dto.js';
import { InvoiceItem } from './entities/invoice-item.entity.js';
import { Invoice } from './entities/invoice.entity.js';
import { formatDateInTimezone } from '../common/intl/reference-data.js';
import { computeBalanceDue, deriveReconciledInvoiceStatus } from './invoice-balance.js';
import { buildInvoicePdfDocDefinition } from './invoice-pdf.builder.js';
import { InvoiceStatus } from './invoice-status.enum.js';
import { assertValidInvoiceTransition } from './invoice-status.state-machine.js';
import { CreditNotesRepository } from './repositories/credit-notes.repository.js';
import { InvoiceItemsRepository } from './repositories/invoice-items.repository.js';
import { InvoicesRepository } from './repositories/invoices.repository.js';

export interface InvoiceWithBalance extends Invoice {
  creditedAmount: number;
  paidAmount: number;
  balanceDue: number;
}

export interface InvoiceDetail extends InvoiceWithBalance {
  items: InvoiceItem[];
}

const PDF_SIGNED_URL_TTL_SECONDS = 5 * 60;
const DEFAULT_DUE_DAYS = 30;

type LineItemSnapshot = Omit<
  InvoiceItem,
  | 'id'
  | 'organizationId'
  | 'invoiceId'
  | 'lineTaxableAmount'
  | 'lineTaxAmount'
  | 'lineTotalAmount'
  | 'createdAt'
  | 'updatedAt'
>;

@Injectable()
export class InvoicesService {
  constructor(
    private readonly invoicesRepository: InvoicesRepository,
    private readonly invoiceItemsRepository: InvoiceItemsRepository,
    private readonly creditNotesRepository: CreditNotesRepository,
    private readonly paymentTotalsService: PaymentTotalsService,
    private readonly catalogItemsService: CatalogItemsService,
    private readonly taxRulesService: TaxRulesService,
    private readonly taxCalculationService: TaxCalculationService,
    private readonly quotationsService: QuotationsService,
    private readonly customersService: CustomersService,
    private readonly organizationsService: OrganizationsService,
    private readonly auditService: AuditService,
    private readonly pdfService: PdfService,
    @Inject(STORAGE_PROVIDER) private readonly storageProvider: StorageProvider,
    @Inject(EMAIL_PROVIDER) private readonly emailProvider: EmailProvider,
    @Optional() private readonly emailLimiter?: DocumentEmailLimiterService,
  ) {}

  async list(): Promise<InvoiceWithBalance[]> {
    const invoices = await this.invoicesRepository.listForCurrentOrganization();
    if (invoices.length === 0) {
      return [];
    }
    const ids = invoices.map((i) => i.id);
    const creditedMap = await this.creditNotesRepository.sumByInvoiceIds(ids);
    const paidMap = await this.paymentTotalsService.getCompletedPaidAmountsForInvoices(ids);
    return invoices.map((invoice) => {
      const creditedAmount = creditedMap.get(invoice.id) ?? 0;
      const paidAmount = paidMap.get(invoice.id) ?? 0;
      return {
        ...invoice,
        creditedAmount,
        paidAmount,
        balanceDue: computeBalanceDue(invoice.totalAmount, creditedAmount, paidAmount),
      };
    });
  }

  async findById(id: string): Promise<Invoice> {
    const invoice = await this.invoicesRepository.findByIdInCurrentOrganization(id);
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    return invoice;
  }

  lockForUpdate(id: string): Promise<Invoice> {
    return this.findByIdForUpdate(id);
  }

  async findDetailById(id: string): Promise<InvoiceDetail> {
    const invoice = await this.findById(id);
    const items = await this.invoiceItemsRepository.listForInvoice(id);
    const creditedAmount = await this.creditNotesRepository.sumForInvoice(id);
    const paidAmount = await this.paymentTotalsService.getCompletedPaidAmountForInvoice(id);
    return {
      ...invoice,
      creditedAmount,
      paidAmount,
      balanceDue: computeBalanceDue(invoice.totalAmount, creditedAmount, paidAmount),
      items,
    };
  }

  getCreditedAmountForInvoice(invoiceId: string): Promise<number> {
    return this.creditNotesRepository.sumForInvoice(invoiceId);
  }

  async create(dto: CreateInvoiceDto): Promise<InvoiceDetail> {
    await this.customersService.findById(dto.customerId);

    const { lineInputs, snapshots } = await this.resolveLineItems(dto.items, dto.currencyCode);
    const calculation = this.taxCalculationService.calculate(lineInputs);
    await this.organizationsService.assertCanCreateInvoice();
    const { number, prefix } = await this.organizationsService.reserveNextInvoiceNumber();

    const invoice = await this.invoicesRepository.create({
      number,
      numberPrefix: prefix,
      customerId: dto.customerId,
      quotationId: null,
      status: InvoiceStatus.DRAFT,
      currencyCode: dto.currencyCode,
      subtotalAmount: calculation.subtotal,
      taxTotalAmount: calculation.taxTotal,
      totalAmount: calculation.total,
      dueDate: dto.dueDate,
      notes: dto.notes ?? null,
      pdfStorageKey: null,
      sentAt: null,
      emailedAt: null,
      voidedAt: null,
    });

    const items = await this.saveItems(invoice.id, snapshots, calculation.lines);
    return {
      ...invoice,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: invoice.totalAmount,
      items,
    };
  }

  /**
   * Idempotent: if this quotation already has an invoice, that same
   * invoice is returned rather than a new one being created -- see
   * docs/architecture/invoicing.md. Copies the quotation's own
   * already-snapshotted line-item fields directly (no catalog/tax
   * lookups, no `TaxCalculationService` call) per the same doc.
   */
  async convertFromQuotation(
    quotationId: string,
    dto: ConvertQuotationDto,
  ): Promise<InvoiceDetail> {
    const existing = await this.invoicesRepository.findByQuotationId(quotationId);
    if (existing) {
      return this.findDetailById(existing.id);
    }

    const quotation = await this.quotationsService.findDetailById(quotationId);
    if (quotation.status !== QuotationStatus.ACCEPTED) {
      throw new BadRequestException('Only an accepted quotation can be converted to an invoice');
    }

    await this.organizationsService.assertCanCreateInvoice();
    const { number, prefix } = await this.organizationsService.reserveNextInvoiceNumber();
    const organization = await this.organizationsService.getCurrentOrganization();
    const dueDate = dto.dueDate ?? defaultDueDate(organization?.timezone);

    const invoice = await this.invoicesRepository.create({
      number,
      numberPrefix: prefix,
      customerId: quotation.customerId,
      quotationId: quotation.id,
      status: InvoiceStatus.DRAFT,
      currencyCode: quotation.currencyCode,
      subtotalAmount: quotation.subtotalAmount,
      taxTotalAmount: quotation.taxTotalAmount,
      totalAmount: quotation.totalAmount,
      dueDate,
      notes: quotation.notes,
      pdfStorageKey: null,
      sentAt: null,
      emailedAt: null,
      voidedAt: null,
    });

    const items: InvoiceItem[] = [];
    for (const quotationItem of quotation.items) {
      items.push(
        await this.invoiceItemsRepository.create({
          invoiceId: invoice.id,
          catalogItemId: quotationItem.catalogItemId,
          position: quotationItem.position,
          name: quotationItem.name,
          description: quotationItem.description,
          quantity: quotationItem.quantity,
          unitPriceAmount: quotationItem.unitPriceAmount,
          lineAmount: quotationItem.lineAmount,
          taxRuleId: quotationItem.taxRuleId,
          taxRuleName: quotationItem.taxRuleName,
          taxRateBasisPoints: quotationItem.taxRateBasisPoints,
          taxIsInclusive: quotationItem.taxIsInclusive,
          lineTaxableAmount: quotationItem.lineTaxableAmount,
          lineTaxAmount: quotationItem.lineTaxAmount,
          lineTotalAmount: quotationItem.lineTotalAmount,
        }),
      );
    }

    return {
      ...invoice,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: invoice.totalAmount,
      items,
    };
  }

  async update(id: string, dto: UpdateInvoiceDto, actorUserId: string): Promise<InvoiceDetail> {
    const invoice = await this.findByIdForUpdate(id);
    if (invoice.status !== InvoiceStatus.DRAFT) {
      throw new BadRequestException('Only a draft invoice can be edited');
    }

    const currencyCode = dto.currencyCode ?? invoice.currencyCode;
    if (dto.currencyCode && dto.currencyCode !== invoice.currencyCode && !dto.items) {
      throw new BadRequestException(
        'Changing currencyCode requires resubmitting items so they can be re-validated against it',
      );
    }
    if (dto.customerId) {
      await this.customersService.findById(dto.customerId);
    }

    const before = auditableInvoiceFields(invoice);

    let updated = await this.invoicesRepository.mergeAndSave(invoice, {
      customerId: dto.customerId,
      currencyCode,
      dueDate: dto.dueDate ?? invoice.dueDate,
      notes: dto.notes !== undefined ? dto.notes : invoice.notes,
    });

    let items = await this.invoiceItemsRepository.listForInvoice(id);

    if (dto.items) {
      const { lineInputs, snapshots } = await this.resolveLineItems(dto.items, currencyCode);
      const calculation = this.taxCalculationService.calculate(lineInputs);

      await this.invoiceItemsRepository.deleteAllForInvoice(id);
      items = await this.saveItems(id, snapshots, calculation.lines);

      updated = await this.invoicesRepository.mergeAndSave(updated, {
        subtotalAmount: calculation.subtotal,
        taxTotalAmount: calculation.taxTotal,
        totalAmount: calculation.total,
      });
    }

    await this.auditService.record({
      actorUserId,
      action: 'invoice.updated',
      entityType: 'invoice',
      entityId: id,
      oldValue: before,
      newValue: auditableInvoiceFields(updated),
    });

    return {
      ...updated,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: updated.totalAmount,
      items,
    };
  }

  async issue(id: string, actorUserId: string): Promise<InvoiceDetail> {
    const invoice = await this.findByIdForUpdate(id);
    assertValidInvoiceTransition(invoice.status, InvoiceStatus.SENT);
    const previousStatus = invoice.status;

    const items = await this.invoiceItemsRepository.listForInvoice(id);
    const customer = await this.customersService.findById(invoice.customerId);
    const organization = await this.organizationsService.getCurrentOrganization();
    const issuedAt = new Date();

    const pdfBuffer = await this.pdfService.generate(
      buildInvoicePdfDocDefinition({
        organizationName: organization.name,
        organizationTimezone: organization.timezone,
        customerName: customer.name,
        customerEmail: customer.email,
        invoice: { ...invoice, sentAt: issuedAt },
        items,
      }),
    );

    const pdfStorageKey = `org/${invoice.organizationId}/invoices/${invoice.id}/invoice-${invoice.number}.pdf`;
    await this.storageProvider.upload({
      key: pdfStorageKey,
      body: pdfBuffer,
      contentType: 'application/pdf',
    });

    const updated = await this.invoicesRepository.mergeAndSave(invoice, {
      status: InvoiceStatus.SENT,
      pdfStorageKey,
      sentAt: issuedAt,
    });

    await this.auditService.record({
      actorUserId,
      action: 'invoice.issued',
      entityType: 'invoice',
      entityId: id,
      oldValue: { status: previousStatus },
      newValue: { status: InvoiceStatus.SENT, sentAt: issuedAt.toISOString() },
    });

    return {
      ...updated,
      creditedAmount: 0,
      paidAmount: 0,
      balanceDue: updated.totalAmount,
      items,
    };
  }

  async send(id: string, actorUserId: string): Promise<InvoiceDetail> {
    if (this.emailLimiter) {
      return this.emailLimiter.runWithSlot(() => this.sendWithinSlot(id, actorUserId));
    }
    return this.sendWithinSlot(id, actorUserId);
  }

  private async sendWithinSlot(id: string, actorUserId: string): Promise<InvoiceDetail> {
    const snapshot = await this.findById(id);
    const initialEmailedAtMs = snapshot.emailedAt ? snapshot.emailedAt.getTime() : null;

    const invoice = await this.findByIdForUpdate(id);
    if (invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException('Cannot email a void invoice');
    }
    const lockedEmailedAtMs = invoice.emailedAt ? invoice.emailedAt.getTime() : null;
    if (
      lockedEmailedAtMs !== initialEmailedAtMs ||
      this.invoicesRepository.wasEmailedSinceRequestStart(id)
    ) {
      throw new ConflictException('This invoice was already emailed by a concurrent request');
    }

    const items = await this.invoiceItemsRepository.listForInvoice(id);
    const customer = await this.customersService.findById(invoice.customerId);
    if (!customer.email) {
      throw new BadRequestException('Customer has no email address on file');
    }
    const organization = await this.organizationsService.getCurrentOrganization();
    const invoiceNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`;

    if (invoice.status === InvoiceStatus.DRAFT) {
      const previousStatus = invoice.status;
      const issuedAt = new Date();

      const pdfBuffer = await this.pdfService.generate(
        buildInvoicePdfDocDefinition({
          organizationName: organization.name,
          organizationTimezone: organization.timezone,
          customerName: customer.name,
          customerEmail: customer.email,
          invoice: { ...invoice, sentAt: issuedAt },
          items,
        }),
      );

      const pdfStorageKey = `org/${invoice.organizationId}/invoices/${invoice.id}/invoice-${invoice.number}.pdf`;
      await this.storageProvider.upload({
        key: pdfStorageKey,
        body: pdfBuffer,
        contentType: 'application/pdf',
      });

      await this.emailProvider.send({
        to: customer.email,
        subject: `${organization.name}: Invoice ${invoiceNumber}`,
        text: `Hi ${customer.name},\n\nPlease find attached invoice ${invoiceNumber}, due ${invoice.dueDate}.\n\nThanks,\n${organization.name}`,
        attachments: [
          {
            filename: `invoice-${invoice.number}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
      });

      const updated = await this.invoicesRepository.mergeAndSave(invoice, {
        status: InvoiceStatus.SENT,
        pdfStorageKey,
        sentAt: issuedAt,
      });
      const emailedAt = await this.invoicesRepository.stampEmailedAtNow(id);
      updated.emailedAt = emailedAt;
      this.invoicesRepository.recordEmailed(id);

      await this.auditService.record({
        actorUserId,
        action: 'invoice.status_changed',
        entityType: 'invoice',
        entityId: id,
        oldValue: { status: previousStatus },
        newValue: { status: InvoiceStatus.SENT },
      });
      await this.auditService.record({
        actorUserId,
        action: 'invoice.emailed',
        entityType: 'invoice',
        entityId: id,
        oldValue: { emailedAt: null },
        newValue: { emailedAt: emailedAt.toISOString(), to: customer.email },
      });

      return {
        ...updated,
        creditedAmount: 0,
        paidAmount: 0,
        balanceDue: updated.totalAmount,
        items,
      };
    }

    if (!invoice.pdfStorageKey) {
      throw new BadRequestException('This invoice has no stored PDF to email');
    }

    const previousEmailedAt = invoice.emailedAt;
    const pdfBuffer = await this.storageProvider.download(invoice.pdfStorageKey);

    await this.emailProvider.send({
      to: customer.email,
      subject: `${organization.name}: Invoice ${invoiceNumber}`,
      text: `Hi ${customer.name},\n\nPlease find attached invoice ${invoiceNumber}, due ${invoice.dueDate}.\n\nThanks,\n${organization.name}`,
      attachments: [
        {
          filename: `invoice-${invoice.number}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
    });

    const emailedAt = await this.invoicesRepository.stampEmailedAtNow(id);
    invoice.emailedAt = emailedAt;
    this.invoicesRepository.recordEmailed(id);

    await this.auditService.record({
      actorUserId,
      action: 'invoice.emailed',
      entityType: 'invoice',
      entityId: id,
      oldValue: { emailedAt: previousEmailedAt ? previousEmailedAt.toISOString() : null },
      newValue: { emailedAt: emailedAt.toISOString(), to: customer.email },
    });

    const creditedAmount = await this.creditNotesRepository.sumForInvoice(id);
    const paidAmount = await this.paymentTotalsService.getCompletedPaidAmountForInvoice(id);
    return {
      ...invoice,
      creditedAmount,
      paidAmount,
      balanceDue: computeBalanceDue(invoice.totalAmount, creditedAmount, paidAmount),
      items,
    };
  }

  async void(id: string, actorUserId: string): Promise<Invoice> {
    const invoice = await this.findByIdForUpdate(id);
    assertValidInvoiceTransition(invoice.status, InvoiceStatus.VOID);
    const previousStatus = invoice.status; // see the identical note in send() above

    const updated = await this.invoicesRepository.mergeAndSave(invoice, {
      status: InvoiceStatus.VOID,
      voidedAt: new Date(),
    });

    await this.auditService.record({
      actorUserId,
      action: 'invoice.status_changed',
      entityType: 'invoice',
      entityId: id,
      oldValue: { status: previousStatus },
      newValue: { status: InvoiceStatus.VOID },
    });

    return updated;
  }

  async getPdfDownloadUrl(id: string): Promise<{ url: string }> {
    const invoice = await this.findById(id);
    if (!invoice.pdfStorageKey) {
      throw new BadRequestException('This invoice has not been sent yet, so no PDF exists');
    }
    const url = await this.storageProvider.getSignedDownloadUrl(
      invoice.pdfStorageKey,
      PDF_SIGNED_URL_TTL_SECONDS,
    );
    return { url };
  }

  async findByIdForUpdate(id: string): Promise<Invoice> {
    const invoice = await this.invoicesRepository.findByIdForUpdate(id);
    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    return invoice;
  }

  /**
   * Called by `PaymentsService` (module boundary: `payments` never imports
   * `InvoicesRepository` directly) whenever a payment is recorded or refunded
   * against an invoice. Derives the target status from net completed payments
   * (preserving `VOID`), validates the transition via the invoice state
   * machine, and writes an audit entry whenever the status actually changes.
   */
  async applyPaymentReconciliation(
    id: string,
    totalPaidAmount: number,
    actorUserId: string,
  ): Promise<Invoice> {
    const creditedAmount = await this.creditNotesRepository.sumForInvoice(id);
    return this.reconcileInvoiceStatus(id, creditedAmount, totalPaidAmount, actorUserId);
  }

  /**
   * Reconciles an invoice's status after any credit note, payment, or refund
   * using the single balance definition (`total - credits - completed payments`).
   */
  async reconcileInvoiceStatus(
    id: string,
    creditedAmount: number,
    paidAmount: number,
    actorUserId: string,
  ): Promise<Invoice> {
    const invoice = await this.findById(id);
    if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.DRAFT) {
      return invoice;
    }

    const organization = await this.organizationsService.getCurrentOrganization();
    const todayIso = formatDateInTimezone(new Date(), organization?.timezone);

    const targetStatus = deriveReconciledInvoiceStatus({
      currentStatus: invoice.status,
      totalAmount: invoice.totalAmount,
      creditedAmount,
      paidAmount,
      dueDate: invoice.dueDate,
      todayIso,
    });

    if (invoice.status === targetStatus) {
      return invoice;
    }

    assertValidInvoiceTransition(invoice.status, targetStatus);
    const previousStatus = invoice.status;
    const updated = await this.invoicesRepository.mergeAndSave(invoice, {
      status: targetStatus,
    });

    await this.auditService.record({
      actorUserId,
      action: 'invoice.status_changed',
      entityType: 'invoice',
      entityId: id,
      oldValue: { status: previousStatus },
      newValue: { status: targetStatus },
    });

    return updated;
  }

  private async resolveLineItems(
    itemDtos: CreateInvoiceItemDto[],
    currencyCode: string,
  ): Promise<{ lineInputs: TaxLineInput[]; snapshots: LineItemSnapshot[] }> {
    const lineInputs: TaxLineInput[] = [];
    const snapshots: LineItemSnapshot[] = [];

    for (const [index, itemDto] of itemDtos.entries()) {
      const catalogItem = await this.catalogItemsService.findById(itemDto.catalogItemId);
      if (catalogItem.currencyCode !== currencyCode) {
        throw new BadRequestException(
          `Catalog item "${catalogItem.name}" is priced in ${catalogItem.currencyCode}, not the invoice's currency ${currencyCode}`,
        );
      }

      let taxRules: TaxRuleInput[] = [];
      let taxRuleId: string | null = null;
      let taxRuleName: string | null = null;
      let taxRateBasisPoints = 0;
      let taxIsInclusive = false;

      if (catalogItem.taxRuleId) {
        const taxRule = await this.taxRulesService.findById(catalogItem.taxRuleId);
        taxRuleId = taxRule.id;
        taxRuleName = taxRule.name;
        taxRateBasisPoints = taxRule.rateBasisPoints;
        taxIsInclusive = taxRule.isInclusive;
        taxRules = [
          {
            id: taxRule.id,
            name: taxRule.name,
            rateBasisPoints: taxRule.rateBasisPoints,
            isInclusive: taxRule.isInclusive,
          },
        ];
      }

      const lineAmount = catalogItem.priceAmount * itemDto.quantity;
      lineInputs.push({ amount: lineAmount, taxRules });
      snapshots.push({
        position: index,
        catalogItemId: catalogItem.id,
        name: itemDto.name ?? catalogItem.name,
        description: itemDto.description ?? catalogItem.description,
        quantity: itemDto.quantity,
        unitPriceAmount: catalogItem.priceAmount,
        lineAmount,
        taxRuleId,
        taxRuleName,
        taxRateBasisPoints,
        taxIsInclusive,
      });
    }

    return { lineInputs, snapshots };
  }

  private async saveItems(
    invoiceId: string,
    snapshots: LineItemSnapshot[],
    lineResults: ReturnType<TaxCalculationService['calculate']>['lines'],
  ): Promise<InvoiceItem[]> {
    const items: InvoiceItem[] = [];
    for (const [index, snapshot] of snapshots.entries()) {
      const lineResult = lineResults[index];
      items.push(
        await this.invoiceItemsRepository.create({
          invoiceId,
          ...snapshot,
          lineTaxableAmount: lineResult.taxableAmount,
          lineTaxAmount: lineResult.taxTotal,
          lineTotalAmount: lineResult.total,
        }),
      );
    }
    return items;
  }
}

function defaultDueDate(timezone?: string | null): string {
  const todayStr = formatDateInTimezone(new Date(), timezone);
  const [y, m, d] = todayStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + DEFAULT_DUE_DAYS));
  return date.toISOString().slice(0, 10);
}

function auditableInvoiceFields(invoice: Invoice) {
  return {
    status: invoice.status,
    subtotalAmount: invoice.subtotalAmount,
    taxTotalAmount: invoice.taxTotalAmount,
    totalAmount: invoice.totalAmount,
    dueDate: invoice.dueDate,
    notes: invoice.notes,
  };
}
