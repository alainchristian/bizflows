import { InvoiceStatus } from './invoice-status.enum.js';

/**
 * Single authoritative definition of an invoice's remaining balance due:
 * `balanceDue = max(0, totalAmount - creditedAmount - paidAmount)`.
 */
export function computeBalanceDue(
  totalAmount: number,
  creditedAmount: number,
  paidAmount: number,
): number {
  return Math.max(0, totalAmount - creditedAmount - paidAmount);
}

/**
 * Derives the target invoice status after a credit note, payment, or refund.
 *
 * - `VOID` and `DRAFT` are untouched.
 * - `balanceDue === 0` => `PAID` (whether settled by payments, credits, or both).
 * - `paidAmount > 0` (and `balanceDue > 0`) => `PARTIALLY_PAID`.
 *   Credits alone never move an invoice to `PARTIALLY_PAID`.
 * - Otherwise (`paidAmount === 0` and `balanceDue > 0`) => `OVERDUE` if past
 *   `dueDate`, else `SENT`.
 */
export function deriveReconciledInvoiceStatus(params: {
  currentStatus: InvoiceStatus;
  totalAmount: number;
  creditedAmount: number;
  paidAmount: number;
  dueDate: string;
  todayIso?: string;
}): InvoiceStatus {
  const { currentStatus, totalAmount, creditedAmount, paidAmount, dueDate } = params;
  if (currentStatus === InvoiceStatus.VOID || currentStatus === InvoiceStatus.DRAFT) {
    return currentStatus;
  }

  const balanceDue = computeBalanceDue(totalAmount, creditedAmount, paidAmount);
  if (balanceDue === 0) {
    return InvoiceStatus.PAID;
  }

  const todayIso = params.todayIso ?? new Date().toISOString().slice(0, 10);
  if (dueDate < todayIso) {
    return InvoiceStatus.OVERDUE;
  }

  if (paidAmount > 0) {
    return InvoiceStatus.PARTIALLY_PAID;
  }

  return InvoiceStatus.SENT;
}
