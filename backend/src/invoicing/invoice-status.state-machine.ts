import { BadRequestException } from '@nestjs/common';
import { InvoiceStatus } from './invoice-status.enum.js';

/**
 * Explicit state machine, same discipline as quotations
 * (quotation-status.state-machine.ts) -- an invalid transition is a 400 at
 * the service layer, not something only the UI prevents.
 *
 * `VOID` is reachable from every non-terminal, non-paid state (draft,
 * sent, partially_paid, overdue) -- a paid invoice is never voided (a
 * credit note is the correct instrument for correcting a paid invoice,
 * see docs/architecture/invoicing.md). Both `PAID` and `VOID` are
 * terminal: nothing transitions out of either.
 *
 * `PARTIALLY_PAID`/`PAID` have no real trigger yet (Step 10's payments
 * module owns recording amounts and deriving these), but the transitions
 * are modeled now so Step 10 has a correct, already-validated state
 * machine to call into rather than needing to touch this file.
 * `OVERDUE` is reachable from `SENT`/`PARTIALLY_PAID` only -- driven by
 * the scheduled job (jobs/overdue-invoices.service.ts), and itself can
 * still receive a payment (-> PARTIALLY_PAID/PAID) or be voided.
 */
const ALLOWED_TRANSITIONS: Record<InvoiceStatus, ReadonlySet<InvoiceStatus>> = {
  [InvoiceStatus.DRAFT]: new Set([InvoiceStatus.SENT, InvoiceStatus.VOID]),
  [InvoiceStatus.SENT]: new Set([
    InvoiceStatus.PARTIALLY_PAID,
    InvoiceStatus.PAID,
    InvoiceStatus.OVERDUE,
    InvoiceStatus.VOID,
  ]),
  [InvoiceStatus.PARTIALLY_PAID]: new Set([
    InvoiceStatus.PAID,
    InvoiceStatus.OVERDUE,
    InvoiceStatus.VOID,
  ]),
  [InvoiceStatus.OVERDUE]: new Set([
    InvoiceStatus.PARTIALLY_PAID,
    InvoiceStatus.PAID,
    InvoiceStatus.VOID,
  ]),
  [InvoiceStatus.PAID]: new Set(),
  [InvoiceStatus.VOID]: new Set(),
};

export function isValidInvoiceTransition(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return ALLOWED_TRANSITIONS[from].has(to);
}

export function assertValidInvoiceTransition(from: InvoiceStatus, to: InvoiceStatus): void {
  if (!isValidInvoiceTransition(from, to)) {
    throw new BadRequestException(`Cannot transition an invoice from "${from}" to "${to}"`);
  }
}
