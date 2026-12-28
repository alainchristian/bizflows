import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvoiceStatus } from '../invoicing/invoice-status.enum.js';
import { PaymentMethod } from './payment-method.enum.js';
import { PaymentStatus } from './payment-status.enum.js';
import { PaymentsService } from './payments.service.js';

describe('PaymentsService', () => {
  let service: PaymentsService;
  let paymentsRepository: {
    findAllOrdered: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    findByInvoiceId: ReturnType<typeof vi.fn>;
    findByIdempotencyKey: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    mergeAndSave: ReturnType<typeof vi.fn>;
  };
  let invoicesService: {
    findById: ReturnType<typeof vi.fn>;
    findByIdForUpdate: ReturnType<typeof vi.fn>;
    applyPaymentReconciliation: ReturnType<typeof vi.fn>;
  };
  let customersService: { findById: ReturnType<typeof vi.fn> };
  let auditService: { record: ReturnType<typeof vi.fn> };
  let paymentProvider: { name: string; createPaymentLink: ReturnType<typeof vi.fn> };

  const baseInvoice = {
    id: 'inv-1',
    organizationId: 'org-1',
    number: 1,
    numberPrefix: 'INV-',
    customerId: 'cust-1',
    status: InvoiceStatus.SENT,
    currencyCode: 'USD',
    totalAmount: 10000,
  };

  beforeEach(() => {
    paymentsRepository = {
      findAllOrdered: vi.fn().mockResolvedValue([]),
      findOne: vi.fn(),
      findByInvoiceId: vi.fn().mockResolvedValue([]),
      findByIdempotencyKey: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async (data) => ({ id: 'pay-1', ...data })),
      mergeAndSave: vi
        .fn()
        .mockImplementation(async (entity, partial) => Object.assign(entity, partial)),
    };
    invoicesService = {
      findById: vi.fn().mockResolvedValue(baseInvoice),
      findByIdForUpdate: vi.fn().mockResolvedValue(baseInvoice),
      applyPaymentReconciliation: vi.fn().mockResolvedValue(baseInvoice),
    };
    customersService = {
      findById: vi.fn().mockResolvedValue({ id: 'cust-1', name: 'Acme', email: 'ap@acme.test' }),
    };
    auditService = { record: vi.fn().mockResolvedValue({}) };
    paymentProvider = {
      name: 'manual',
      createPaymentLink: vi.fn().mockResolvedValue({
        provider: 'manual',
        reference: 'PAY-INV-0001-1',
        url: 'http://localhost:5173/invoices/inv-1?payRef=PAY-INV-0001-1',
      }),
    };

    service = new PaymentsService(
      paymentsRepository as never,
      invoicesService as never,
      customersService as never,
      auditService as never,
      paymentProvider as never,
    );
  });

  it('records a partial payment and reconciles the invoice', async () => {
    const payment = await service.record(
      { invoiceId: 'inv-1', amount: 4000, method: PaymentMethod.BANK_TRANSFER },
      'user-1',
    );

    expect(payment.amount).toBe(4000);
    expect(payment.status).toBe(PaymentStatus.COMPLETED);
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment.recorded', entityId: 'pay-1' }),
    );
    expect(invoicesService.applyPaymentReconciliation).toHaveBeenCalledWith('inv-1', 4000, 'user-1');
  });

  it('rejects overpayment beyond remaining balance', async () => {
    paymentsRepository.findByInvoiceId.mockResolvedValue([
      { id: 'pay-0', amount: 7000, status: PaymentStatus.COMPLETED },
    ]);

    await expect(
      service.record({ invoiceId: 'inv-1', amount: 4000, method: PaymentMethod.CARD }, 'user-1'),
    ).rejects.toThrow(BadRequestException);
    expect(paymentsRepository.create).not.toHaveBeenCalled();
  });

  it('rejects recording payment on a draft or void invoice', async () => {
    invoicesService.findByIdForUpdate.mockResolvedValue({ ...baseInvoice, status: InvoiceStatus.DRAFT });

    await expect(
      service.record({ invoiceId: 'inv-1', amount: 1000, method: PaymentMethod.CASH }, 'user-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns existing payment when idempotencyKey matches an earlier request', async () => {
    const prior = {
      id: 'pay-existing',
      invoiceId: 'inv-1',
      amount: 4000,
      status: PaymentStatus.COMPLETED,
    };
    paymentsRepository.findByIdempotencyKey.mockResolvedValue(prior);

    const result = await service.record(
      { invoiceId: 'inv-1', amount: 4000, method: PaymentMethod.BANK_TRANSFER },
      'user-1',
      'idem-key-1',
    );

    expect(result).toBe(prior);
    expect(paymentsRepository.create).not.toHaveBeenCalled();
  });

  it('refunds a completed payment and records an audit entry', async () => {
    paymentsRepository.findOne.mockResolvedValue({
      id: 'pay-1',
      status: PaymentStatus.COMPLETED,
      amount: 4000,
    });

    const refunded = await service.refund('pay-1', { reason: 'Duplicate wire' }, 'user-1');

    expect(refunded.status).toBe(PaymentStatus.REFUNDED);
    expect(refunded.refundReason).toBe('Duplicate wire');
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.refunded',
        oldValue: { status: PaymentStatus.COMPLETED },
        newValue: { status: PaymentStatus.REFUNDED, reason: 'Duplicate wire' },
      }),
    );
  });

  it('throws NotFoundException when payment does not exist', async () => {
    paymentsRepository.findOne.mockResolvedValue(null);
    await expect(service.findById('missing')).rejects.toThrow(NotFoundException);
  });
});
