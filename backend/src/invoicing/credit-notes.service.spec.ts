import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreditNotesService } from './credit-notes.service.js';
import { InvoiceStatus } from './invoice-status.enum.js';

describe('CreditNotesService', () => {
  let creditNotesRepository: {
    create: ReturnType<typeof vi.fn>;
    listForInvoice: ReturnType<typeof vi.fn>;
    findByIdInCurrentOrganization: ReturnType<typeof vi.fn>;
    sumForInvoice: ReturnType<typeof vi.fn>;
  };
  let invoicesRepository: { findByIdForUpdate: ReturnType<typeof vi.fn> };
  let invoicesService: { reconcileInvoiceStatus: ReturnType<typeof vi.fn> };
  let paymentTotalsService: { getCompletedPaidAmountForInvoice: ReturnType<typeof vi.fn> };
  let organizationsService: { reserveNextCreditNoteNumber: ReturnType<typeof vi.fn> };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let service: CreditNotesService;

  beforeEach(() => {
    creditNotesRepository = {
      create: vi.fn((input) => Promise.resolve({ id: 'credit-note-1', ...input })),
      listForInvoice: vi.fn(),
      findByIdInCurrentOrganization: vi.fn(),
      sumForInvoice: vi.fn().mockResolvedValue(0),
    };
    invoicesRepository = {
      findByIdForUpdate: vi.fn().mockResolvedValue({
        id: 'invoice-1',
        status: InvoiceStatus.SENT,
        currencyCode: 'USD',
        totalAmount: 22000,
      }),
    };
    invoicesService = {
      reconcileInvoiceStatus: vi.fn().mockResolvedValue(undefined),
    };
    paymentTotalsService = {
      getCompletedPaidAmountForInvoice: vi.fn().mockResolvedValue(0),
    };
    organizationsService = { reserveNextCreditNoteNumber: vi.fn().mockResolvedValue(1) };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };

    service = new CreditNotesService(
      creditNotesRepository as never,
      invoicesRepository as never,
      invoicesService as never,
      paymentTotalsService as never,
      organizationsService as never,
      auditService as never,
    );
  });

  it('locks the invoice, creates a credit note, audit-logs it, and reconciles status', async () => {
    const result = await service.create(
      'invoice-1',
      { amount: 5000, reason: 'Partial credit' },
      'user-1',
    );

    expect(invoicesRepository.findByIdForUpdate).toHaveBeenCalledWith('invoice-1');
    expect(result).toMatchObject({
      invoiceId: 'invoice-1',
      number: 1,
      amount: 5000,
      currencyCode: 'USD',
    });
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'credit_note.created', entityType: 'credit_note' }),
    );
    expect(invoicesService.reconcileInvoiceStatus).toHaveBeenCalledWith(
      'invoice-1',
      5000,
      0,
      'user-1',
    );
  });

  it('rejects a credit note on a draft or void invoice', async () => {
    for (const status of [InvoiceStatus.DRAFT, InvoiceStatus.VOID]) {
      invoicesRepository.findByIdForUpdate.mockResolvedValue({
        id: 'invoice-1',
        status,
        currencyCode: 'USD',
        totalAmount: 22000,
      });

      await expect(
        service.create('invoice-1', { amount: 1000, reason: 'Not allowed' }, 'user-1'),
      ).rejects.toThrow(/Cannot issue a credit note/);
    }
    expect(creditNotesRepository.create).not.toHaveBeenCalled();
  });

  it('rejects an amount exceeding current balanceDue (after prior credits and payments)', async () => {
    creditNotesRepository.sumForInvoice.mockResolvedValue(10000);
    paymentTotalsService.getCompletedPaidAmountForInvoice.mockResolvedValue(7000);
    // balanceDue = 22000 - 10000 - 7000 = 5000

    await expect(
      service.create('invoice-1', { amount: 5001, reason: 'Too much' }, 'user-1'),
    ).rejects.toThrow(/exceeds current balance due \(5000\)/);
    expect(creditNotesRepository.create).not.toHaveBeenCalled();
  });

  it('404s when the invoice does not exist in the current organization', async () => {
    invoicesRepository.findByIdForUpdate.mockResolvedValue(null);

    await expect(
      service.create('missing', { amount: 100, reason: 'x' }, 'user-1'),
    ).rejects.toThrow('Invoice not found');
  });
});
