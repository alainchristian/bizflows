import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogItemType } from '../catalog-item-type.enum.js';
import { TaxCalculationService } from '../tax-calculation.service.js';
import { QuotationStatus } from './quotation-status.enum.js';
import { QuotationsService } from './quotations.service.js';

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
  rateBasisPoints: 1000, // 10%, exclusive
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

describe('QuotationsService', () => {
  let quotationsRepository: {
    create: ReturnType<typeof vi.fn>;
    findByIdInCurrentOrganization: ReturnType<typeof vi.fn>;
    findByIdForUpdate: ReturnType<typeof vi.fn>;
    wasEmailedSinceRequestStart: ReturnType<typeof vi.fn>;
    recordEmailed: ReturnType<typeof vi.fn>;
    stampEmailedAtNow: ReturnType<typeof vi.fn>;
    listForCurrentOrganization: ReturnType<typeof vi.fn>;
    mergeAndSave: ReturnType<typeof vi.fn>;
    nextNumber: ReturnType<typeof vi.fn>;
  };
  let quotationItemsRepository: {
    create: ReturnType<typeof vi.fn>;
    listForQuotation: ReturnType<typeof vi.fn>;
    deleteAllForQuotation: ReturnType<typeof vi.fn>;
  };
  let catalogItemsService: { findById: ReturnType<typeof vi.fn> };
  let taxRulesService: { findById: ReturnType<typeof vi.fn> };
  let customersService: { findById: ReturnType<typeof vi.fn> };
  let organizationsService: {
    getCurrentOrganization: ReturnType<typeof vi.fn>;
    reserveNextQuotationNumber: ReturnType<typeof vi.fn>;
  };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let pdfService: { generate: ReturnType<typeof vi.fn> };
  let storageProvider: {
    upload: ReturnType<typeof vi.fn>;
    download: ReturnType<typeof vi.fn>;
    getSignedDownloadUrl: ReturnType<typeof vi.fn>;
  };
  let emailProvider: { send: ReturnType<typeof vi.fn> };
  let service: QuotationsService;

  beforeEach(() => {
    quotationsRepository = {
      create: vi.fn((input) =>
        Promise.resolve({ id: 'quotation-1', organizationId: 'org-1', ...input }),
      ),
      findByIdInCurrentOrganization: vi.fn(),
      findByIdForUpdate: vi.fn(),
      wasEmailedSinceRequestStart: vi.fn().mockReturnValue(false),
      recordEmailed: vi.fn(),
      stampEmailedAtNow: vi.fn().mockResolvedValue(new Date('2026-12-30T12:00:00.000Z')),
      listForCurrentOrganization: vi.fn(),
      // Matches real TypeORM's `Repository.merge`, which mutates `entity`
      // in place and returns that same reference -- see the identical note
      // in invoices.service.spec.ts.
      mergeAndSave: vi.fn((entity, partial) => Promise.resolve(Object.assign(entity, partial))),
      nextNumber: vi.fn().mockResolvedValue(1),
    };
    quotationItemsRepository = {
      create: vi.fn((input) => Promise.resolve({ id: `item-${input.position}`, ...input })),
      listForQuotation: vi.fn().mockResolvedValue([]),
      deleteAllForQuotation: vi.fn(),
    };
    catalogItemsService = { findById: vi.fn().mockResolvedValue(CATALOG_ITEM) };
    taxRulesService = { findById: vi.fn().mockResolvedValue(TAX_RULE) };
    customersService = { findById: vi.fn().mockResolvedValue(CUSTOMER) };
    organizationsService = {
      getCurrentOrganization: vi.fn().mockResolvedValue({ name: 'Test Org' }),
      reserveNextQuotationNumber: vi.fn().mockResolvedValue(1),
    };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };
    pdfService = { generate: vi.fn().mockResolvedValue(Buffer.from('pdf-bytes')) };
    storageProvider = {
      upload: vi.fn().mockResolvedValue(undefined),
      download: vi.fn().mockResolvedValue(Buffer.from('stored-quote-pdf')),
      getSignedDownloadUrl: vi.fn().mockResolvedValue('https://signed.example/quotation.pdf'),
    };
    emailProvider = { send: vi.fn().mockResolvedValue(undefined) };

    service = new QuotationsService(
      quotationsRepository as never,
      quotationItemsRepository as never,
      catalogItemsService as never,
      taxRulesService as never,
      new TaxCalculationService(),
      customersService as never,
      organizationsService as never,
      auditService as never,
      pdfService as never,
      storageProvider as never,
      emailProvider as never,
    );
  });

  describe('create', () => {
    it('snapshots the catalog item and tax rule fields onto the line item at creation time', async () => {
      const result = await service.create({
        customerId: 'customer-1',
        currencyCode: 'USD',
        items: [{ catalogItemId: 'catalog-1', quantity: 2 }],
      });

      // 2 x $100.00 = $200.00 taxable, +10% exclusive tax = $20.00 tax, $220.00 total.
      expect(result.subtotalAmount).toBe(20000);
      expect(result.taxTotalAmount).toBe(2000);
      expect(result.totalAmount).toBe(22000);

      expect(quotationItemsRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          catalogItemId: 'catalog-1',
          name: 'Consulting Hour',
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
        }),
      );
    });

    it('rejects a customer that does not exist in the current organization', async () => {
      customersService.findById.mockRejectedValue(new Error('Customer not found'));

      await expect(
        service.create({
          customerId: 'missing',
          currencyCode: 'USD',
          items: [{ catalogItemId: 'catalog-1', quantity: 1 }],
        }),
      ).rejects.toThrow('Customer not found');
      expect(quotationsRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a catalog item priced in a different currency than the quotation', async () => {
      await expect(
        service.create({
          customerId: 'customer-1',
          currencyCode: 'EUR',
          items: [{ catalogItemId: 'catalog-1', quantity: 1 }],
        }),
      ).rejects.toThrow(/priced in USD/);
    });

    it("editing the tax rule's rate afterwards does not affect an already-created quotation's snapshot", async () => {
      const result = await service.create({
        customerId: 'customer-1',
        currencyCode: 'USD',
        items: [{ catalogItemId: 'catalog-1', quantity: 1 }],
      });
      expect(result.taxTotalAmount).toBe(1000); // 10% of $100.00

      // Simulate the tax rule's rate changing after the fact -- the
      // service must never re-read it for an existing quotation.
      taxRulesService.findById.mockResolvedValue({ ...TAX_RULE, rateBasisPoints: 2500 });

      expect(result.taxTotalAmount).toBe(1000);
      const createdItemCall = quotationItemsRepository.create.mock.calls.at(-1)?.[0];
      expect(createdItemCall.taxRateBasisPoints).toBe(1000);
    });
  });

  describe('update', () => {
    it('rejects editing a non-draft quotation', async () => {
      quotationsRepository.findByIdForUpdate.mockResolvedValue({
        id: 'quotation-1',
        status: QuotationStatus.SENT,
      });

      await expect(service.update('quotation-1', { notes: 'new notes' })).rejects.toThrow(
        'Only a draft quotation can be edited',
      );
    });
  });

  describe('status transitions', () => {
    const draft = {
      id: 'quotation-1',
      status: QuotationStatus.DRAFT,
      customerId: 'customer-1',
      organizationId: 'org-1',
      number: 1,
      emailedAt: null,
    };
    const sent = {
      ...draft,
      status: QuotationStatus.SENT,
      pdfStorageKey: 'org/org-1/quotations/quotation-1/quotation-1.pdf',
    };

    it('issues a draft without emailing: generates PDF, uploads it, transitions to sent, and writes audit log', async () => {
      customersService.findById.mockResolvedValueOnce({ ...CUSTOMER, email: null });
      quotationsRepository.findByIdForUpdate.mockResolvedValue({ ...draft } as never);

      const result = await service.issue('quotation-1', 'user-1');

      expect(pdfService.generate).toHaveBeenCalled();
      expect(storageProvider.upload).toHaveBeenCalledWith(
        expect.objectContaining({ contentType: 'application/pdf' }),
      );
      expect(emailProvider.send).not.toHaveBeenCalled();
      expect(result.status).toBe(QuotationStatus.SENT);
      expect(result.emailedAt).toBeNull();
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'quotation.issued' }),
      );
    });

    it('sends a draft: generates a PDF, uploads it, emails the customer, transitions to sent, and writes audit logs', async () => {
      quotationsRepository.findByIdInCurrentOrganization.mockResolvedValue({ ...draft } as never);
      quotationsRepository.findByIdForUpdate.mockResolvedValue({ ...draft } as never);

      const result = await service.send('quotation-1', 'user-1');

      expect(pdfService.generate).toHaveBeenCalled();
      expect(storageProvider.upload).toHaveBeenCalledWith(
        expect.objectContaining({ contentType: 'application/pdf' }),
      );
      expect(emailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: CUSTOMER.email }),
      );
      expect(result.status).toBe(QuotationStatus.SENT);
      expect(result.emailedAt).toBeInstanceOf(Date);
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'quotation.issued' }),
      );
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'quotation.emailed' }),
      );
    });

    it('re-emails a sent quotation using the stored PDF without generating a new one', async () => {
      quotationsRepository.findByIdInCurrentOrganization.mockResolvedValue({ ...sent } as never);
      quotationsRepository.findByIdForUpdate.mockResolvedValue({ ...sent } as never);

      await service.send('quotation-1', 'user-1');

      expect(pdfService.generate).not.toHaveBeenCalled();
      expect(storageProvider.download).toHaveBeenCalledWith(sent.pdfStorageKey);
      expect(emailProvider.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: CUSTOMER.email,
          attachments: [
            expect.objectContaining({ content: Buffer.from('stored-quote-pdf') }),
          ],
        }),
      );
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'quotation.emailed' }),
      );
    });

    it('rejects emailing when emailedAt changed while waiting for the row lock (409)', async () => {
      quotationsRepository.findByIdInCurrentOrganization.mockResolvedValue({
        ...draft,
        emailedAt: null,
      } as never);
      quotationsRepository.findByIdForUpdate.mockResolvedValue({
        ...sent,
        emailedAt: new Date('2026-12-30T12:00:00.000Z'),
      } as never);

      await expect(service.send('quotation-1', 'user-1')).rejects.toThrow(
        'This quotation was already emailed by a concurrent request',
      );
      expect(emailProvider.send).not.toHaveBeenCalled();
    });

    it('rejects sending a quotation that is already accepted', async () => {
      quotationsRepository.findByIdInCurrentOrganization.mockResolvedValue({
        ...sent,
        status: QuotationStatus.ACCEPTED,
      } as never);
      quotationsRepository.findByIdForUpdate.mockResolvedValue({
        ...sent,
        status: QuotationStatus.ACCEPTED,
      } as never);

      await expect(service.send('quotation-1', 'user-1')).rejects.toThrow(
        'Cannot transition a quotation from "accepted" to "sent"',
      );
      expect(emailProvider.send).not.toHaveBeenCalled();
    });

    it('rejects accepting a quotation that was never sent', async () => {
      quotationsRepository.findByIdForUpdate.mockResolvedValue({ ...draft } as never);

      await expect(service.accept('quotation-1')).rejects.toThrow(
        'Cannot transition a quotation from "draft" to "accepted"',
      );
    });

    it('rejects accepting an already-rejected quotation', async () => {
      quotationsRepository.findByIdForUpdate.mockResolvedValue({
        ...sent,
        status: QuotationStatus.REJECTED,
      } as never);

      await expect(service.accept('quotation-1')).rejects.toThrow(
        'Cannot transition a quotation from "rejected" to "accepted"',
      );
    });

    it('accepts a sent quotation', async () => {
      quotationsRepository.findByIdForUpdate.mockResolvedValue({ ...sent } as never);

      const result = await service.accept('quotation-1');

      expect(result.status).toBe(QuotationStatus.ACCEPTED);
    });
  });

  describe('getPdfDownloadUrl', () => {
    it('rejects a quotation that has never been sent', async () => {
      quotationsRepository.findByIdInCurrentOrganization.mockResolvedValue({
        id: 'quotation-1',
        status: QuotationStatus.DRAFT,
        pdfStorageKey: null,
      } as never);

      await expect(service.getPdfDownloadUrl('quotation-1')).rejects.toThrow(
        'This quotation has not been sent yet',
      );
    });

    it('returns a signed URL for a sent quotation', async () => {
      quotationsRepository.findByIdInCurrentOrganization.mockResolvedValue({
        id: 'quotation-1',
        status: QuotationStatus.SENT,
        pdfStorageKey: 'org/org-1/quotations/quotation-1/quotation-1.pdf',
      } as never);

      const result = await service.getPdfDownloadUrl('quotation-1');

      expect(result.url).toBe('https://signed.example/quotation.pdf');
    });
  });
});
