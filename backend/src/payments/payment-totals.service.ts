import { Injectable } from '@nestjs/common';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { Payment } from './entities/payment.entity.js';
import { PaymentStatus } from './payment-status.enum.js';

/**
 * Read-only service exported by `PaymentsReadModule` so `InvoicingModule` can
 * query completed payment totals for an invoice without importing
 * `PaymentsRepository` directly or creating a circular dependency with
 * `PaymentsModule` (CLAUDE.md rule 1).
 */
@Injectable()
export class PaymentTotalsService {
  constructor(private readonly tenantContext: TenantContextStore) {}

  async getCompletedPaidAmountForInvoice(invoiceId: string): Promise<number> {
    const map = await this.getCompletedPaidAmountsForInvoices([invoiceId]);
    return map.get(invoiceId) ?? 0;
  }

  async getCompletedPaidAmountsForInvoices(invoiceIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (invoiceIds.length === 0) {
      return result;
    }

    const organizationId = this.tenantContext.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }

    const rows = await this.tenantContext
      .getRepository(Payment)
      .createQueryBuilder('payment')
      .select('payment.invoiceId', 'invoiceId')
      .addSelect('COALESCE(SUM(payment.amount), 0)', 'totalPaid')
      .where('payment.organizationId = :organizationId', { organizationId })
      .andWhere('payment.invoiceId IN (:...invoiceIds)', { invoiceIds })
      .andWhere('payment.status = :status', { status: PaymentStatus.COMPLETED })
      .groupBy('payment.invoiceId')
      .getRawMany<{ invoiceId: string; totalPaid: string }>();

    for (const row of rows) {
      result.set(row.invoiceId, Number(row.totalPaid ?? 0));
    }
    return result;
  }
}
