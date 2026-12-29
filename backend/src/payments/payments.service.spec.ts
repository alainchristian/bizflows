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
    findByIdForUpdate: ReturnType<typeof vi.fn>;
    findByInvoiceId: ReturnType<typeof vi.fn>;
    findByIdempotencyKey: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    mergeAndSave: ReturnType<typeof vi.fn>;
  };
  let invoicesService: {
    findById: ReturnType<typeof vi.fn>;
    findByIdForUpdate: ReturnType<typeof vi.fn>;
    getCreditedAmountForInvoice: ReturnType<typeof vi.fn>;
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
      findByIdForUpdate: vi.fn(),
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
      getCreditedAmountForInvoice: vi.fn().mockResolvedValue(0),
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

  it('rejects recording payment on a draft, void, or already-paid invoice', async () => {
    for (const status of [InvoiceStatus.DRAFT, InvoiceStatus.VOID, InvoiceStatus.PAID]) {
      invoicesService.findByIdForUpdate.mockResolvedValue({ ...baseInvoice, status });

      await expect(
        service.record({ invoiceId: 'inv-1', amount: 1000, method: PaymentMethod.CASH }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('returns existing payment when idempotencyKey matches an earlier request', async () => {
    const prior = {
      id: 'pay-existing',
      invoiceId: 'inv-1',
      amount: 4000,
      method: PaymentMethod.BANK_TRANSFER,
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

  it('rejects idempotencyKey reuse when method, amount, or invoiceId differs', async () => {
    const prior = {
      id: 'pay-existing',
      invoiceId: 'inv-1',
      amount: 4000,
      method: PaymentMethod.BANK_TRANSFER,
      status: PaymentStatus.COMPLETED,
    };
    paymentsRepository.findByIdempotencyKey.mockResolvedValue(prior);

    await expect(
      service.record(
        { invoiceId: 'inv-1', amount: 4000, method: PaymentMethod.CARD },
        'user-1',
        'idem-key-1',
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.record(
        { invoiceId: 'inv-1', amount: 5000, method: PaymentMethod.BANK_TRANSFER },
        'user-1',
        'idem-key-1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('translates PostgreSQL unique violation (23505) on idempotencyKey into BadRequestException', async () => {
    paymentsRepository.create.mockRejectedValueOnce({ driverError: { code: '23505' } });

    await expect(
      service.record(
        { invoiceId: 'inv-1', amount: 4000, method: PaymentMethod.BANK_TRANSFER },
        'user-1',
        'idem-collision',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('refunds a completed payment under FOR UPDATE lock, records audit, and reconciles invoice', async () => {
    const payment = {
      id: 'pay-1',
      invoiceId: 'inv-1',
      status: PaymentStatus.COMPLETED,
      amount: 4000,
    };
    paymentsRepository.findByIdForUpdate.mockResolvedValue(payment);
    paymentsRepository.findByInvoiceId.mockResolvedValue([
      { ...payment, status: PaymentStatus.REFUNDED },
    ]);

    const refunded = await service.refund('pay-1', { reason: 'Duplicate wire' }, 'user-1');

    expect(paymentsRepository.findByIdForUpdate).toHaveBeenCalledWith('pay-1');
    expect(invoicesService.findByIdForUpdate).toHaveBeenCalledWith('inv-1');
    expect(refunded.status).toBe(PaymentStatus.REFUNDED);
    expect(refunded.refundReason).toBe('Duplicate wire');
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.refunded',
        oldValue: { status: PaymentStatus.COMPLETED },
        newValue: { status: PaymentStatus.REFUNDED, reason: 'Duplicate wire' },
      }),
    );
    expect(invoicesService.applyPaymentReconciliation).toHaveBeenCalledWith('inv-1', 0, 'user-1');
  });

  it('rejects refunding an already-refunded payment', async () => {
    paymentsRepository.findByIdForUpdate.mockResolvedValue({
      id: 'pay-1',
      invoiceId: 'inv-1',
      status: PaymentStatus.REFUNDED,
      amount: 4000,
    });

    await expect(
      service.refund('pay-1', { reason: 'Second attempt' }, 'user-1'),
    ).rejects.toThrow(BadRequestException);
    expect(paymentsRepository.mergeAndSave).not.toHaveBeenCalled();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('propagates failure during refund so the enclosing transaction rolls back atomically', async () => {
    paymentsRepository.findByIdForUpdate.mockResolvedValue({
      id: 'pay-1',
      invoiceId: 'inv-1',
      status: PaymentStatus.COMPLETED,
      amount: 4000,
    });
    auditService.record.mockRejectedValueOnce(new Error('audit write failed'));

    await expect(
      service.refund('pay-1', { reason: 'Rollback check' }, 'user-1'),
    ).rejects.toThrow('audit write failed');
    expect(invoicesService.applyPaymentReconciliation).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when payment does not exist', async () => {
    paymentsRepository.findOne.mockResolvedValue(null);
    await expect(service.findById('missing')).rejects.toThrow(NotFoundException);
  });

  it('rejects a payment with paidAt more than 5 minutes in the future and allows past dates (R2)', async () => {
    const futureDate = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await expect(
      service.record(
        { invoiceId: 'inv-1', amount: 1000, method: PaymentMethod.BANK_TRANSFER, paidAt: futureDate },
        'user-1',
      ),
    ).rejects.toThrow('Payment date cannot be in the future');
    expect(paymentsRepository.create).not.toHaveBeenCalled();

    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const pastPayment = await service.record(
      { invoiceId: 'inv-1', amount: 1000, method: PaymentMethod.BANK_TRANSFER, paidAt: pastDate },
      'user-1',
    );
    expect(pastPayment.amount).toBe(1000);
  });
});
