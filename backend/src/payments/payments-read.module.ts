import { Module } from '@nestjs/common';
import { PaymentTotalsService } from './payment-totals.service.js';

/**
 * Lightweight read-only module within the `payments` domain that exposes
 * completed payment totals without depending on `InvoicingModule`, avoiding
 * any circular dependency between `invoicing` and `payments`.
 */
@Module({
  providers: [PaymentTotalsService],
  exports: [PaymentTotalsService],
})
export class PaymentsReadModule {}
