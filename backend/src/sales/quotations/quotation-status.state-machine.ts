import { BadRequestException } from '@nestjs/common';
import { QuotationStatus } from './quotation-status.enum.js';

/**
 * The quotation lifecycle is an explicit state machine, not a free-form
 * status string, per CLAUDE.md/build-order Step 8 -- an invalid transition
 * (e.g. accepting an already-rejected quote) must be rejected at the
 * service layer, not merely hidden by the UI. `ACCEPTED`/`REJECTED`/
 * `EXPIRED` are all terminal: once a customer has responded (or a quote has
 * lapsed), nothing moves it again. A new quote is the correct fix for a
 * changed mind, not reopening an old one.
 *
 * `EXPIRED` is reachable only via an explicit `expire()` call for now --
 * there is no scheduler yet to run it automatically on `validUntil` (that
 * infrastructure arrives in Step 9/15, see
 * docs/architecture/document-generation-and-delivery.md).
 */
const ALLOWED_TRANSITIONS: Record<QuotationStatus, ReadonlySet<QuotationStatus>> = {
  [QuotationStatus.DRAFT]: new Set([QuotationStatus.SENT]),
  [QuotationStatus.SENT]: new Set([
    QuotationStatus.ACCEPTED,
    QuotationStatus.REJECTED,
    QuotationStatus.EXPIRED,
  ]),
  [QuotationStatus.ACCEPTED]: new Set(),
  [QuotationStatus.REJECTED]: new Set(),
  [QuotationStatus.EXPIRED]: new Set(),
};

export function isValidQuotationTransition(
  from: QuotationStatus,
  to: QuotationStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].has(to);
}

/** Throws a 400, not a 500 -- this is a normal, user-triggerable business-rule violation. */
export function assertValidQuotationTransition(
  from: QuotationStatus,
  to: QuotationStatus,
): void {
  if (!isValidQuotationTransition(from, to)) {
    throw new BadRequestException(
      `Cannot transition a quotation from "${from}" to "${to}"`,
    );
  }
}
