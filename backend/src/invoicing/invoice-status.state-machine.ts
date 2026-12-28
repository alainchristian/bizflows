import { BadRequestException } from '@nestjs/common';
import { InvoiceStatus } from './invoice-status.enum.js';

/**
 * Explicit state machine, same discipline as quotations
 * (quotation-status.state-machine.ts) -- an invalid transition is a 400 at
 * the service layer, not something only the UI prevents.
 *
 * `VOID` is reachable from every non-terminal, non-paid state (draft,
 * sent, partially_paid, overdue) -- a paid invoice is never voided (a
 * credit note or payment refund is the correct instrument). `VOID` is
 * strictly terminal: nothing transitions out of it.
 *
 * Payment reconciliation (Step 10 / 10c.1) drives transitions into
 * `PARTIALLY_PAID` and `PAID`, and payment refunds can reopen a `PAID` or
 * `PARTIALLY_PAID` invoice back to `PARTIALLY_PAID`, `SENT`, or `OVERDUE`
 * depending on the remaining net-paid amount and due date. `PAID` still
 * never transitions to `DRAFT` or `VOID`.
 *
 * `OVERDUE` is reachable from `SENT`/`PARTIALLY_PAID` (scheduled job) or
 * from `PAID` when a refund reopens an already-past-due invoice, and can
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
    InvoiceStatus.SENT,
    InvoiceStatus.PAID,
    InvoiceStatus.OVERDUE,
    InvoiceStatus.VOID,
  ]),
  [InvoiceStatus.OVERDUE]: new Set([
    InvoiceStatus.PARTIALLY_PAID,
    InvoiceStatus.PAID,
    InvoiceStatus.VOID,
  ]),
  [InvoiceStatus.PAID]: new Set([
    InvoiceStatus.PARTIALLY_PAID,
    InvoiceStatus.SENT,
    InvoiceStatus.OVERDUE,
  ]),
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
