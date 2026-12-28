import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Payment } from '../entities/payment.entity.js';

@Injectable()
export class PaymentsRepository extends TenantScopedRepository<Payment> {
  constructor(private readonly tenantContextStore: TenantContextStore) {
    super(Payment, tenantContextStore);
  }

  findAllOrdered(): Promise<Payment[]> {
    return this.find({ order: { paidAt: 'DESC', createdAt: 'DESC' } });
  }

  findByInvoiceId(invoiceId: string): Promise<Payment[]> {
    return this.find({
      where: { invoiceId },
      order: { paidAt: 'ASC', createdAt: 'ASC' },
    });
  }

  findByIdempotencyKey(idempotencyKey: string): Promise<Payment | null> {
    return this.findOne({ where: { idempotencyKey } });
  }

  /**
   * Acquires a row-level `FOR UPDATE` lock on a payment for the lifetime of
   * the current request's transaction, preventing concurrent refund requests
   * on the same payment from racing past the status check. Scoped by hand with
   * `organizationId` per CLAUDE.md rule 3.
   */
  findByIdForUpdate(id: string): Promise<Payment | null> {
    const organizationId = this.tenantContextStore.organizationId;
    if (!organizationId) {
      throw new Error(
        'No organization context is set for this request. Is OrganizationContextGuard applied to this route?',
      );
    }
    return this.tenantContextStore
      .getRepository(Payment)
      .createQueryBuilder('payment')
      .setLock('pessimistic_write')
      .where('payment.id = :id', { id })
      .andWhere('payment.organizationId = :organizationId', { organizationId })
      .getOne();
  }
}
