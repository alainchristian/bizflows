import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { InvoiceStatus } from './invoice-status.enum.js';
import {
  assertValidInvoiceTransition,
  isValidInvoiceTransition,
} from './invoice-status.state-machine.js';

const ALL_STATUSES = Object.values(InvoiceStatus);

describe('InvoiceStatus state machine', () => {
  it.each([
    [InvoiceStatus.DRAFT, InvoiceStatus.SENT],
    [InvoiceStatus.DRAFT, InvoiceStatus.VOID],
    [InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID],
    [InvoiceStatus.SENT, InvoiceStatus.PAID],
    [InvoiceStatus.SENT, InvoiceStatus.OVERDUE],
    [InvoiceStatus.SENT, InvoiceStatus.VOID],
    [InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.SENT],
    [InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.PAID],
    [InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE],
    [InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.VOID],
    [InvoiceStatus.OVERDUE, InvoiceStatus.PARTIALLY_PAID],
    [InvoiceStatus.OVERDUE, InvoiceStatus.PAID],
    [InvoiceStatus.OVERDUE, InvoiceStatus.VOID],
    [InvoiceStatus.PAID, InvoiceStatus.PARTIALLY_PAID],
    [InvoiceStatus.PAID, InvoiceStatus.SENT],
    [InvoiceStatus.PAID, InvoiceStatus.OVERDUE],
  ])('allows %s -> %s', (from, to) => {
    expect(isValidInvoiceTransition(from, to)).toBe(true);
    expect(() => assertValidInvoiceTransition(from, to)).not.toThrow();
  });

  it.each([
    [InvoiceStatus.DRAFT, InvoiceStatus.PARTIALLY_PAID],
    [InvoiceStatus.DRAFT, InvoiceStatus.PAID],
    [InvoiceStatus.DRAFT, InvoiceStatus.OVERDUE],
    [InvoiceStatus.SENT, InvoiceStatus.DRAFT],
    [InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.DRAFT],
    [InvoiceStatus.OVERDUE, InvoiceStatus.SENT],
    [InvoiceStatus.OVERDUE, InvoiceStatus.DRAFT],
    [InvoiceStatus.PAID, InvoiceStatus.DRAFT],
    [InvoiceStatus.PAID, InvoiceStatus.VOID],
  ])('rejects %s -> %s', (from, to) => {
    expect(isValidInvoiceTransition(from, to)).toBe(false);
    expect(() => assertValidInvoiceTransition(from, to)).toThrow(BadRequestException);
  });

  it('never voids an already-paid invoice', () => {
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.VOID)).toBe(false);
  });

  it('void is reachable from every non-paid, non-terminal state but is itself terminal', () => {
    for (const from of [
      InvoiceStatus.DRAFT,
      InvoiceStatus.SENT,
      InvoiceStatus.PARTIALLY_PAID,
      InvoiceStatus.OVERDUE,
    ]) {
      expect(isValidInvoiceTransition(from, InvoiceStatus.VOID)).toBe(true);
    }
    for (const to of ALL_STATUSES) {
      expect(isValidInvoiceTransition(InvoiceStatus.VOID, to)).toBe(false);
    }
  });

  it('paid can only reopen via refund reconciliation, never to draft or void', () => {
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.PARTIALLY_PAID)).toBe(true);
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.SENT)).toBe(true);
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.OVERDUE)).toBe(true);
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.DRAFT)).toBe(false);
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.VOID)).toBe(false);
    expect(isValidInvoiceTransition(InvoiceStatus.PAID, InvoiceStatus.PAID)).toBe(false);
  });
});
