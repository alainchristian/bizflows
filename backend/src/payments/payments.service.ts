import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { hasValidCurrencyDecimals } from '../common/intl/reference-data.js';
import { CustomersService } from '../crm/customers.service.js';
import { InvoiceStatus } from '../invoicing/invoice-status.enum.js';
import { computeBalanceDue } from '../invoicing/invoice-balance.js';
import { InvoicesService } from '../invoicing/invoices.service.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { RefundPaymentDto } from './dto/refund-payment.dto.js';
import { Payment } from './entities/payment.entity.js';
import { PaymentStatus } from './payment-status.enum.js';
import {
  PAYMENT_PROVIDER,
  type PaymentLinkResult,
  type PaymentProvider,
} from './providers/payment-provider.interface.js';
import { PaymentsRepository } from './repositories/payments.repository.js';

export interface InvoicePaymentSummary {
  invoiceId: string;
  totalAmount: number;
  creditedAmount: number;
  paidAmount: number;
  remainingAmount: number;
  balanceDue: number;
  currencyCode: string;
  payments: Payment[];
}

const MAX_FUTURE_PAID_AT_MS = 5 * 60 * 1000;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly paymentsRepository: PaymentsRepository,
    private readonly invoicesService: InvoicesService,
    private readonly customersService: CustomersService,
    private readonly auditService: AuditService,
    @Inject(PAYMENT_PROVIDER) private readonly paymentProvider: PaymentProvider,
  ) {}

  findAll(): Promise<Payment[]> {
    return this.paymentsRepository.findAllOrdered();
  }

  async findById(id: string): Promise<Payment> {
    const payment = await this.paymentsRepository.findOne({ where: { id } });
    if (!payment) {
      throw new NotFoundException('Payment not found');
    }
    return payment;
  }

  async listForInvoice(invoiceId: string): Promise<InvoicePaymentSummary> {
    const invoice = await this.invoicesService.findById(invoiceId);
    const payments = await this.paymentsRepository.findByInvoiceId(invoiceId);
    const creditedAmount = await this.invoicesService.getCreditedAmountForInvoice(invoiceId);
    const paidAmount = payments
      .filter((p) => p.status === PaymentStatus.COMPLETED)
      .reduce((sum, p) => sum + p.amount, 0);
    const balanceDue = computeBalanceDue(invoice.totalAmount, creditedAmount, paidAmount);

    return {
      invoiceId: invoice.id,
      totalAmount: invoice.totalAmount,
      creditedAmount,
      paidAmount,
      remainingAmount: balanceDue,
      balanceDue,
      currencyCode: invoice.currencyCode,
      payments,
    };
  }

  async record(
    dto: CreatePaymentDto,
    actorUserId: string,
    headerIdempotencyKey?: string,
  ): Promise<Payment> {
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    if (Number.isNaN(paidAt.getTime())) {
      throw new BadRequestException('Invalid payment date');
    }
    if (dto.paidAt && paidAt.getTime() > Date.now() + MAX_FUTURE_PAID_AT_MS) {
      throw new BadRequestException('Payment date cannot be in the future');
    }

    const idempotencyKey = (headerIdempotencyKey ?? dto.idempotencyKey)?.trim() || null;

    // Acquire a row lock on the invoice first so concurrent payment requests
    // for the same invoice serialize cleanly (preventing both duplicate
    // idempotent writes and concurrent overpayment races).
    const invoice = await this.invoicesService.findByIdForUpdate(dto.invoiceId);

    if (idempotencyKey) {
      const existingByKey = await this.paymentsRepository.findByIdempotencyKey(idempotencyKey);
      if (existingByKey) {
        if (
          existingByKey.invoiceId !== invoice.id ||
          existingByKey.amount !== dto.amount ||
          existingByKey.method !== dto.method
        ) {
          throw new BadRequestException(
            'Idempotency key was already used with different payment parameters',
          );
        }
        return existingByKey;
      }
    }

    if (invoice.status === InvoiceStatus.DRAFT || invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException(
        `Cannot record a payment against a "${invoice.status}" invoice`,
      );
    }
    if (invoice.status === InvoiceStatus.PAID) {
      throw new BadRequestException('This invoice is already fully paid');
    }
    if (!hasValidCurrencyDecimals(dto.amount, invoice.currencyCode)) {
      throw new BadRequestException(
        `${invoice.currencyCode} uses whole amounts only (no decimal places)`,
      );
    }

    const existing = await this.paymentsRepository.findByInvoiceId(invoice.id);
    const creditedAmount = await this.invoicesService.getCreditedAmountForInvoice(invoice.id);
    const alreadyPaid = existing
      .filter((p) => p.status === PaymentStatus.COMPLETED)
      .reduce((sum, p) => sum + p.amount, 0);
    const remaining = computeBalanceDue(invoice.totalAmount, creditedAmount, alreadyPaid);

    if (dto.amount > remaining) {
      throw new BadRequestException(
        `Payment amount (${dto.amount}) exceeds remaining invoice balance (${remaining})`,
      );
    }

    let payment: Payment;
    try {
      payment = await this.paymentsRepository.create({
        invoiceId: invoice.id,
        customerId: invoice.customerId,
        amount: dto.amount,
        currencyCode: invoice.currencyCode,
        method: dto.method,
        status: PaymentStatus.COMPLETED,
        provider: 'manual',
        providerReference: dto.providerReference?.trim() || null,
        idempotencyKey,
        paidAt,
        notes: dto.notes?.trim() || null,
        refundedAt: null,
        refundReason: null,
      });
    } catch (error) {
      if (idempotencyKey && isUniqueViolationError(error)) {
        throw new BadRequestException(
          'Idempotency key was already used with a different payment request',
        );
      }
      throw error;
    }

    await this.auditService.record({
      actorUserId,
      action: 'payment.recorded',
      entityType: 'payment',
      entityId: payment.id,
      oldValue: null,
      newValue: {
        invoiceId: payment.invoiceId,
        amount: payment.amount,
        currencyCode: payment.currencyCode,
        method: payment.method,
      },
    });

    const newTotalPaid = alreadyPaid + payment.amount;
    await this.invoicesService.applyPaymentReconciliation(invoice.id, newTotalPaid, actorUserId);

    return payment;
  }

  async refund(id: string, dto: RefundPaymentDto, actorUserId: string): Promise<Payment> {
    // Acquire a row-level FOR UPDATE lock on the payment first so concurrent
    // refund attempts against the same payment serialize cleanly.
    const payment = await this.paymentsRepository.findByIdForUpdate(id);
    if (!payment) {
      throw new NotFoundException('Payment not found');
    }
    if (payment.status === PaymentStatus.REFUNDED) {
      throw new BadRequestException('Payment has already been refunded');
    }
    if (payment.status !== PaymentStatus.COMPLETED) {
      throw new BadRequestException(`Cannot refund a payment in "${payment.status}" status`);
    }

    // Also lock the parent invoice so net-paid calculation and status
    // reconciliation serialize with concurrent payments/refunds on that invoice.
    await this.invoicesService.findByIdForUpdate(payment.invoiceId);

    const previousStatus = payment.status;
    const updated = await this.paymentsRepository.mergeAndSave(payment, {
      status: PaymentStatus.REFUNDED,
      refundedAt: new Date(),
      refundReason: dto.reason.trim(),
    });

    await this.auditService.record({
      actorUserId,
      action: 'payment.refunded',
      entityType: 'payment',
      entityId: updated.id,
      oldValue: { status: previousStatus },
      newValue: { status: PaymentStatus.REFUNDED, reason: updated.refundReason },
    });

    const invoicePayments = await this.paymentsRepository.findByInvoiceId(payment.invoiceId);
    const netPaid = invoicePayments
      .filter((p) => p.status === PaymentStatus.COMPLETED)
      .reduce((sum, p) => sum + p.amount, 0);
    await this.invoicesService.applyPaymentReconciliation(payment.invoiceId, netPaid, actorUserId);

    return updated;
  }

  async createPaymentLink(invoiceId: string): Promise<PaymentLinkResult> {
    const summary = await this.listForInvoice(invoiceId);
    const invoice = await this.invoicesService.findById(invoiceId);
    if (invoice.status === InvoiceStatus.DRAFT || invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException(
        `Cannot generate a payment link for a "${invoice.status}" invoice`,
      );
    }
    if (summary.remainingAmount <= 0) {
      throw new BadRequestException('This invoice has no remaining balance to pay');
    }
    const customer = await this.customersService.findById(invoice.customerId);
    const invoiceNumber = `${invoice.numberPrefix}${String(invoice.number).padStart(4, '0')}`;

    return this.paymentProvider.createPaymentLink({
      invoiceId: invoice.id,
      invoiceNumber,
      amount: summary.remainingAmount,
      currencyCode: invoice.currencyCode,
      customerName: customer.name,
      customerEmail: customer.email,
    });
  }
}

function isUniqueViolationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as { code?: unknown; driverError?: { code?: unknown } };
  return record.code === '23505' || record.driverError?.code === '23505';
}
