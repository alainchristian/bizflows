import { Injectable } from '@nestjs/common';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository.js';
import { TenantContextStore } from '../../common/tenant-context/tenant-context.store.js';
import { Payment } from '../entities/payment.entity.js';

@Injectable()
export class PaymentsRepository extends TenantScopedRepository<Payment> {
  constructor(tenantContext: TenantContextStore) {
    super(Payment, tenantContext);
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
}
