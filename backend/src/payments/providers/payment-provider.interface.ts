export interface CreatePaymentLinkParams {
  invoiceId: string;
  invoiceNumber: string;
  amount: number;
  currencyCode: string;
  customerName: string;
  customerEmail: string | null;
}

export interface PaymentLinkResult {
  provider: string;
  url: string;
  reference: string;
}

/**
 * Provider-agnostic payment adapter contract (blueprint Section 25).
 * Allows swapping between manual/local links and live gateways (e.g. Stripe)
 * via configuration without changing `PaymentsService`.
 */
export interface PaymentProvider {
  readonly name: string;
  createPaymentLink(params: CreatePaymentLinkParams): Promise<PaymentLinkResult>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
