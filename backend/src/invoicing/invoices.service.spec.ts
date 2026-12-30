import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogItemType } from '../sales/catalog-item-type.enum.js';
import { QuotationStatus } from '../sales/quotations/quotation-status.enum.js';
import { TaxCalculationService } from '../sales/tax-calculation.service.js';
import { InvoiceStatus } from './invoice-status.enum.js';
import { InvoicesService } from './invoices.service.js';

const CATALOG_ITEM = {
  id: 'catalog-1',
  name: 'Consulting Hour',
  description: 'One hour of consulting',
  type: CatalogItemType.SERVICE,
  priceAmount: 10000,
  currencyCode: 'USD',
  sku: null,
  isActive: true,
  taxRuleId: 'tax-rule-1',
};

const TAX_RULE = {
  id: 'tax-rule-1',
  name: 'Sales Tax',
  rateBasisPoints: 1000,
  isInclusive: false,
  isActive: true,
};

const CUSTOMER = {
  id: 'customer-1',
  name: 'Acme Co',
  email: 'billing@acme.example',
  phone: null,
  convertedFromLeadId: null,
};

describe('InvoicesService', () => {
  let invoicesRepository: {
    create: ReturnType<typeof vi.fn>;
    findByIdInCurrentOrganization: ReturnType<typeof vi.fn>;
    findByIdForUpdate: ReturnType<typeof vi.fn>;
    wasEmailedSinceRequestStart: ReturnType<typeof vi.fn>;
    recordEmailed: ReturnType<typeof vi.fn>;
    stampEmailedAtNow: ReturnType<typeof vi.fn>;
    findByQuotationId: ReturnType<typeof vi.fn>;
    listForCurrentOrganization: ReturnType<typeof vi.fn>;
    mergeAndSave: ReturnType<typeof vi.fn>;
  };
  let invoiceItemsRepository: {
    create: ReturnType<typeof vi.fn>;
    listForInvoice: ReturnType<typeof vi.fn>;
    deleteAllForInvoice: ReturnType<typeof vi.fn>;
  };
  let creditNotesRepository: {
    sumForInvoice: ReturnType<typeof vi.fn>;
    sumByInvoiceIds: ReturnType<typeof vi.fn>;
  };
  let paymentTotalsService: {
    getCompletedPaidAmountForInvoice: ReturnType<typeof vi.fn>;
    getCompletedPaidAmountsForInvoices: ReturnType<typeof vi.fn>;
  };
  let catalogItemsService: { findById: ReturnType<typeof vi.fn> };
  let taxRulesService: { findById: ReturnType<typeof vi.fn> };
  let quotationsService: { findDetailById: ReturnType<typeof vi.fn> };
  let customersService: { findById: ReturnType<typeof vi.fn> };
  let organizationsService: {
    getCurrentOrganization: ReturnType<typeof vi.fn>;
    reserveNextInvoiceNumber: ReturnType<typeof vi.fn>;
    assertCanCreateInvoice: ReturnType<typeof vi.fn>;
  };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let pdfService: { generate: ReturnType<typeof vi.fn> };
  let storageProvider: {
    upload: ReturnType<typeof vi.fn>;
    download: ReturnType<typeof vi.fn>;
    getSignedDownloadUrl: ReturnType<typeof vi.fn>;
  };
  let emailProvider: { send: ReturnType<typeof vi.fn> };
  let service: InvoicesService;

  beforeEach(() => {
    invoicesRepository = {
      create: vi.fn((input) =>
        Promise.resolve({ id: 'invoice-1', organizationId: 'org-1', ...input }),
      ),
      findByIdInCurrentOrganization: vi.fn(),
      findByIdForUpdate: vi.fn(),
      wasEmailedSinceRequestStart: vi.fn().mockReturnValue(false),
      recordEmailed: vi.fn(),
      stampEmailedAtNow: vi.fn().mockResolvedValue(new Date('2026-12-30T12:00:00.000Z')),
      findByQuotationId: vi.fn().mockResolvedValue(null),
      listForCurrentOrganization: vi.fn(),
      // Real TypeORM's `Repository.merge` mutates `entity` in place and
      // returns that same reference -- `Object.assign` here (not a spread
      // copy) matches that, so a test reading a "before" value off the
      // original object *after* calling mergeAndSave would see the bug
      // this mock previously masked (see invoices.service.ts's send/void
      // "previousStatus" comments).
      mergeAndSave: vi.fn((entity, partial) => Promise.resolve(Object.assign(entity, partial))),
    };
    invoiceItemsRepository = {
      create: vi.fn((input) => Promise.resolve({ id: `item-${input.position}`, ...input })),
      listForInvoice: vi.fn().mockResolvedValue([]),
      deleteAllForInvoice: vi.fn(),
    };
    creditNotesRepository = {
      sumForInvoice: vi.fn().mockResolvedValue(0),
      sumByInvoiceIds: vi.fn().mockResolvedValue(new Map()),
    };
    paymentTotalsService = {
      getCompletedPaidAmountForInvoice: vi.fn().mockResolvedValue(0),
      getCompletedPaidAmountsForInvoices: vi.fn().mockResolvedValue(new Map()),
    };
    catalogItemsService = { findById: vi.fn().mockResolvedValue(CATALOG_ITEM) };
    taxRulesService = { findById: vi.fn().mockResolvedValue(TAX_RULE) };
    quotationsService = { findDetailById: vi.fn() };
    customersService = { findById: vi.fn().mockResolvedValue(CUSTOMER) };
    organizationsService = {
      getCurrentOrganization: vi.fn().mockResolvedValue({ name: 'Test Org' }),
      reserveNextInvoiceNumber: vi.fn().mockResolvedValue({ number: 1, prefix: 'INV-' }),
      assertCanCreateInvoice: vi.fn().mockResolvedValue(undefined),
    };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };
    pdfService = { generate: vi.fn().mockResolvedValue(Buffer.from('pdf-bytes')) };
    storageProvider = {
      upload: vi.fn().mockResolvedValue(undefined),
      download: vi.fn().mockResolvedValue(Buffer.from('stored-pdf-bytes')),
      getSignedDownloadUrl: vi.fn().mockResolvedValue('https://signed.example/invoice.pdf'),
    };
    emailProvider = { send: vi.fn().mockResolvedValue(undefined) };

    service = new InvoicesService(
      invoicesRepository as never,
      invoiceItemsRepository as never,
      creditNotesRepository as never,
      paymentTotalsService as never,
      catalogItemsService as never,
      taxRulesService as never,
      new TaxCalculationService(),
      quotationsService as never,
      customersService as never,
      organizationsService as never,
      auditService as never,
      pdfService as never,
      storageProvider as never,
      emailProvider as never,
    );
  });

  describe('create', () => {
    it('snapshots catalog/tax fields and reserves a number for the current org', async () => {
      const result = await service.create({
        customerId: 'customer-1',
        currencyCode: 'USD',
        dueDate: '2026-10-01',
        items: [{ catalogItemId: 'catalog-1', quantity: 2 }],
      });

      expect(organizationsService.reserveNextInvoiceNumber).toHaveBeenCalled();
      expect(result.number).toBe(1);
      expect(result.numberPrefix).toBe('INV-');
      expect(result.subtotalAmount).toBe(20000);
      expect(result.taxTotalAmount).toBe(2000);
      expect(result.totalAmount).toBe(22000);
      expect(invoiceItemsRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ taxRateBasisPoints: 1000, lineTaxAmount: 2000 }),
      );
    });

    it('rejects a catalog item priced in a different currency', async () => {
      await expect(
        service.create({
          customerId: 'customer-1',
          currencyCode: 'EUR',
          dueDate: '2026-10-01',
          items: [{ catalogItemId: 'catalog-1', quantity: 1 }],
        }),
      ).rejects.toThrow(/priced in USD/);
    });
  });

  describe('convertFromQuotation', () => {
    const acceptedQuotation = {
      id: 'quotation-1',
      status: QuotationStatus.ACCEPTED,
      customerId: 'customer-1',
      currencyCode: 'USD',
      subtotalAmount: 20000,
      taxTotalAmount: 2000,
      totalAmount: 22000,
      notes: 'quote notes',
      items: [
        {
          catalogItemId: 'catalog-1',
          position: 0,
          name: 'Consulting Hour',
          description: null,
          quantity: 2,
          unitPriceAmount: 10000,
          lineAmount: 20000,
          taxRuleId: 'tax-rule-1',
          taxRuleName: 'Sales Tax',
          taxRateBasisPoints: 1000,
          taxIsInclusive: false,
          lineTaxableAmount: 20000,
          lineTaxAmount: 2000,
          lineTotalAmount: 22000,
        },
      ],
    };

    it('copies the already-snapshotted quotation items directly, without re-resolving catalog/tax', async () => {
      quotationsService.findDetailById.mockResolvedValue(acceptedQuotation);

      const result = await service.convertFromQuotation('quotation-1', {});

      expect(catalogItemsService.findById).not.toHaveBeenCalled();
      expect(taxRulesService.findById).not.toHaveBeenCalled();
      expect(result.subtotalAmount).toBe(20000);
      expect(result.taxTotalAmount).toBe(2000);
      expect(result.items[0]).toMatchObject({
        catalogItemId: 'catalog-1',
        taxRateBasisPoints: 1000,
        lineTaxAmount: 2000,
      });
    });

    it('rejects converting a quotation that is not accepted', async () => {
      quotationsService.findDetailById.mockResolvedValue({
        ...acceptedQuotation,
        status: QuotationStatus.SENT,
      });

      await expect(service.convertFromQuotation('quotation-1', {})).rejects.toThrow(
        'Only an accepted quotation can be converted to an invoice',
      );
    });

    it('is idempotent: converting the same quotation twice returns the existing invoice without creating a new one', async () => {
      quotationsService.findDetailById.mockResolvedValue(acceptedQuotation);
      invoicesRepository.findByQuotationId.mockResolvedValue({
        id: 'existing-invoice',
        quotationId: 'quotation-1',
      });
      invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue({
        id: 'existing-invoice',
        quotationId: 'quotation-1',
      });

      const result = await service.convertFromQuotation('quotation-1', {});

      expect(result.id).toBe('existing-invoice');
      expect(invoicesRepository.create).not.toHaveBeenCalled();
      expect(organizationsService.reserveNextInvoiceNumber).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('rejects editing a non-draft invoice', async () => {
      invoicesRepository.findByIdForUpdate.mockResolvedValue({
        id: 'invoice-1',
        status: InvoiceStatus.SENT,
      });

      await expect(service.update('invoice-1', { notes: 'x' }, 'user-1')).rejects.toThrow(
        'Only a draft invoice can be edited',
      );
    });
  });

  describe('status transitions', () => {
    const draft = {
      id: 'invoice-1',
      status: InvoiceStatus.DRAFT,
      customerId: 'customer-1',
      organizationId: 'org-1',
      number: 1,
      numberPrefix: 'INV-',
      dueDate: '2026-10-01',
      emailedAt: null,
    };

    it('issues a draft without emailing: generates PDF, uploads it, transitions to sent, leaves emailedAt null, and audit-logs it', async () => {
      customersService.findById.mockResolvedValueOnce({ ...CUSTOMER, email: null });
      invoicesRepository.findByIdForUpdate.mockResolvedValue({ ...draft } as never);

      const result = await service.issue('invoice-1', 'user-1');

      expect(pdfService.generate).toHaveBeenCalled();
      expect(storageProvider.upload).toHaveBeenCalled();
      expect(emailProvider.send).not.toHaveBeenCalled();
      expect(result.status).toBe(InvoiceStatus.SENT);
      expect(result.emailedAt).toBeNull();
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'invoice.issued',
          oldValue: { status: InvoiceStatus.DRAFT },
        }),
      );
    });

    it('sends a draft: generates a PDF, uploads it, emails the customer, transitions to sent, and audit-logs it', async () => {
      invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue({ ...draft } as never);
      invoicesRepository.findByIdForUpdate.mockResolvedValue({ ...draft } as never);

      const result = await service.send('invoice-1', 'user-1');

      expect(pdfService.generate).toHaveBeenCalled();
      expect(storageProvider.upload).toHaveBeenCalled();
      expect(emailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: CUSTOMER.email }),
      );
      expect(result.status).toBe(InvoiceStatus.SENT);
      expect(result.emailedAt).toBeInstanceOf(Date);
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'invoice.status_changed',
          oldValue: { status: InvoiceStatus.DRAFT },
          newValue: { status: InvoiceStatus.SENT },
        }),
      );
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'invoice.emailed' }),
      );
    });

    it('re-emails an already-issued invoice using the stored PDF without generating a new one', async () => {
      const issued = {
        ...draft,
        status: InvoiceStatus.SENT,
        pdfStorageKey: 'org/org-1/invoices/invoice-1/invoice-1.pdf',
        totalAmount: 22000,
      };
      invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue({ ...issued } as never);
      invoicesRepository.findByIdForUpdate.mockResolvedValue({ ...issued } as never);

      await service.send('invoice-1', 'user-1');

      expect(pdfService.generate).not.toHaveBeenCalled();
      expect(storageProvider.download).toHaveBeenCalledWith(
        'org/org-1/invoices/invoice-1/invoice-1.pdf',
      );
      expect(emailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: CUSTOMER.email,
          attachments: [
            expect.objectContaining({ content: Buffer.from('stored-pdf-bytes') }),
          ],
        }),
      );
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'invoice.emailed' }),
      );
    });

    it('rejects emailing when emailedAt changed while waiting for the row lock (409)', async () => {
      invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue({
        ...draft,
        emailedAt: null,
      } as never);
      invoicesRepository.findByIdForUpdate.mockResolvedValue({
        ...draft,
        status: InvoiceStatus.SENT,
        emailedAt: new Date('2026-12-30T12:00:00.000Z'),
      } as never);

      await expect(service.send('invoice-1', 'user-1')).rejects.toThrow(
        'This invoice was already emailed by a concurrent request',
      );
      expect(emailProvider.send).not.toHaveBeenCalled();
    });

    it('rejects emailing a void invoice', async () => {
      invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue({
        ...draft,
        status: InvoiceStatus.VOID,
      } as never);
      invoicesRepository.findByIdForUpdate.mockResolvedValue({
        ...draft,
        status: InvoiceStatus.VOID,
      } as never);

      await expect(service.send('invoice-1', 'user-1')).rejects.toThrow(
        'Cannot email a void invoice',
      );
    });

    it('voids a sent invoice', async () => {
      invoicesRepository.findByIdForUpdate.mockResolvedValue({
        ...draft,
        status: InvoiceStatus.SENT,
      } as never);

      const result = await service.void('invoice-1', 'user-1');

      expect(result.status).toBe(InvoiceStatus.VOID);
    });

    it('rejects voiding a paid invoice', async () => {
      invoicesRepository.findByIdForUpdate.mockResolvedValue({
        ...draft,
        status: InvoiceStatus.PAID,
      } as never);

      await expect(service.void('invoice-1', 'user-1')).rejects.toThrow(
        'Cannot transition an invoice from "paid" to "void"',
      );
    });
  });

  describe('getPdfDownloadUrl', () => {
    it('rejects an invoice that has never been sent', async () => {
      invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue({
        id: 'invoice-1',
        pdfStorageKey: null,
      } as never);

      await expect(service.getPdfDownloadUrl('invoice-1')).rejects.toThrow(
        'This invoice has not been sent yet',
      );
    });
  });
});
