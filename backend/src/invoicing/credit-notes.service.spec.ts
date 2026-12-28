import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CreditNotesService } from './credit-notes.service.js';

describe('CreditNotesService', () => {
  let creditNotesRepository: {
    create: ReturnType<typeof vi.fn>;
    listForInvoice: ReturnType<typeof vi.fn>;
    findByIdInCurrentOrganization: ReturnType<typeof vi.fn>;
  };
  let invoicesRepository: { findByIdInCurrentOrganization: ReturnType<typeof vi.fn> };
  let organizationsService: { reserveNextCreditNoteNumber: ReturnType<typeof vi.fn> };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let service: CreditNotesService;

  beforeEach(() => {
    creditNotesRepository = {
      create: vi.fn((input) => Promise.resolve({ id: 'credit-note-1', ...input })),
      listForInvoice: vi.fn(),
      findByIdInCurrentOrganization: vi.fn(),
    };
    invoicesRepository = {
      findByIdInCurrentOrganization: vi.fn().mockResolvedValue({
        id: 'invoice-1',
        currencyCode: 'USD',
        totalAmount: 22000,
      }),
    };
    organizationsService = { reserveNextCreditNoteNumber: vi.fn().mockResolvedValue(1) };
    auditService = { record: vi.fn().mockResolvedValue(undefined) };

    service = new CreditNotesService(
      creditNotesRepository as never,
      invoicesRepository as never,
      organizationsService as never,
      auditService as never,
    );
  });

  it('creates a credit note against the invoice and audit-logs it', async () => {
    const result = await service.create(
      'invoice-1',
      { amount: 5000, reason: 'Partial refund' },
      'user-1',
    );

    expect(result).toMatchObject({ invoiceId: 'invoice-1', number: 1, amount: 5000, currencyCode: 'USD' });
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'credit_note.created', entityType: 'credit_note' }),
    );
  });

  it('rejects an amount exceeding the invoice total', async () => {
    await expect(
      service.create('invoice-1', { amount: 99999, reason: 'Too much' }, 'user-1'),
    ).rejects.toThrow(/cannot exceed the invoice's total/);
    expect(creditNotesRepository.create).not.toHaveBeenCalled();
  });

  it('404s when the invoice does not exist in the current organization', async () => {
    invoicesRepository.findByIdInCurrentOrganization.mockResolvedValue(null);

    await expect(
      service.create('missing', { amount: 100, reason: 'x' }, 'user-1'),
    ).rejects.toThrow('Invoice not found');
  });
});
