import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { QuotationStatus } from './quotation-status.enum.js';
import {
  assertValidQuotationTransition,
  isValidQuotationTransition,
} from './quotation-status.state-machine.js';

describe('QuotationStatus state machine', () => {
  it.each([
    [QuotationStatus.DRAFT, QuotationStatus.SENT],
    [QuotationStatus.SENT, QuotationStatus.ACCEPTED],
    [QuotationStatus.SENT, QuotationStatus.REJECTED],
    [QuotationStatus.SENT, QuotationStatus.EXPIRED],
  ])('allows %s -> %s', (from, to) => {
    expect(isValidQuotationTransition(from, to)).toBe(true);
    expect(() => assertValidQuotationTransition(from, to)).not.toThrow();
  });

  it.each([
    [QuotationStatus.DRAFT, QuotationStatus.ACCEPTED],
    [QuotationStatus.DRAFT, QuotationStatus.REJECTED],
    [QuotationStatus.DRAFT, QuotationStatus.EXPIRED],
    [QuotationStatus.DRAFT, QuotationStatus.DRAFT],
    [QuotationStatus.SENT, QuotationStatus.DRAFT],
    [QuotationStatus.SENT, QuotationStatus.SENT],
    [QuotationStatus.ACCEPTED, QuotationStatus.REJECTED],
    [QuotationStatus.ACCEPTED, QuotationStatus.SENT],
    [QuotationStatus.ACCEPTED, QuotationStatus.DRAFT],
    [QuotationStatus.REJECTED, QuotationStatus.ACCEPTED],
    [QuotationStatus.REJECTED, QuotationStatus.SENT],
    [QuotationStatus.EXPIRED, QuotationStatus.SENT],
    [QuotationStatus.EXPIRED, QuotationStatus.ACCEPTED],
  ])('rejects %s -> %s', (from, to) => {
    expect(isValidQuotationTransition(from, to)).toBe(false);
    expect(() => assertValidQuotationTransition(from, to)).toThrow(BadRequestException);
  });

  it('never allows leaving a terminal state, including accepting an already-rejected quote', () => {
    expect(isValidQuotationTransition(QuotationStatus.REJECTED, QuotationStatus.ACCEPTED)).toBe(
      false,
    );
  });
});
