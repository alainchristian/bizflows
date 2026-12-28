import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CreatePaymentLinkParams,
  PaymentLinkResult,
  PaymentProvider,
} from './payment-provider.interface.js';

/**
 * Default local/manual payment provider when no live online gateway
 * (such as Stripe) is configured. Produces a deterministic, shareable
 * hosted reference URL pointing back to the invoice.
 */
@Injectable()
export class ManualPaymentProvider implements PaymentProvider {
  readonly name = 'manual';
  private readonly baseUrl: string;

  constructor(config: ConfigService) {
    const origins = config.get<string>('CORS_ORIGINS') ?? 'http://localhost:5173';
    this.baseUrl = origins.split(',')[0].trim().replace(/\/+$/, '');
  }

  async createPaymentLink(params: CreatePaymentLinkParams): Promise<PaymentLinkResult> {
    const reference = `PAY-${params.invoiceNumber}-${Date.now()}`;
    return {
      provider: this.name,
      reference,
      url: `${this.baseUrl}/invoices/${params.invoiceId}?payRef=${encodeURIComponent(reference)}`,
    };
  }
}
