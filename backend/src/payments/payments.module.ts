import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuditModule } from '../audit/audit.module.js';
import { CommonGuardsModule } from '../common/guards/common-guards.module.js';
import { CrmModule } from '../crm/crm.module.js';
import { InvoicingModule } from '../invoicing/invoicing.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { ManualPaymentProvider } from './providers/manual-payment.provider.js';
import { PAYMENT_PROVIDER } from './providers/payment-provider.interface.js';
import { PaymentsRepository } from './repositories/payments.repository.js';

@Module({
  imports: [ConfigModule, CommonGuardsModule, InvoicingModule, CrmModule, AuditModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentsRepository,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => new ManualPaymentProvider(config),
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
