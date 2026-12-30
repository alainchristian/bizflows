import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { QueryRunner } from 'typeorm';
import { PerCurrencyPlanPricesAndBigintBilling1788600000014 } from './migrations/1788600000014-PerCurrencyPlanPricesAndBigintBilling.js';

describe('PerCurrencyPlanPricesAndBigintBilling1788600000014 down() safety guards (R8 & K1)', () => {
  it('K1: migrations directory contains no test/spec files that would break TypeORM glob loading', () => {
    const migrationsDir = path.resolve(import.meta.dirname, 'migrations');
    const files = readdirSync(migrationsDir);
    const testFiles = files.filter((f) => /\.(spec|test)\./.test(f));
    expect(testFiles).toEqual([]);
  });
  it('refuses rollback when card payments exist without mutating schema', async () => {
    const query = vi.fn().mockResolvedValueOnce([{ count: 2 }]);
    const migration = new PerCurrencyPlanPricesAndBigintBilling1788600000014();

    await expect(migration.down({ query } as unknown as QueryRunner)).rejects.toThrow(
      /method "card"/i,
    );
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('refuses rollback when non-RWF/USD or >32-bit payments exist without mutating schema', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ count: 0 }])
      .mockResolvedValueOnce([{ count: 1 }]);
    const migration = new PerCurrencyPlanPricesAndBigintBilling1788600000014();

    await expect(migration.down({ query } as unknown as QueryRunner)).rejects.toThrow(
      /currencies outside RWF\/USD or amounts exceeding 32-bit/i,
    );
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('refuses rollback when non-RWF/USD or >32-bit plan_prices exist without mutating schema', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ count: 0 }])
      .mockResolvedValueOnce([{ count: 0 }])
      .mockResolvedValueOnce([{ count: 3 }]);
    const migration = new PerCurrencyPlanPricesAndBigintBilling1788600000014();

    await expect(migration.down({ query } as unknown as QueryRunner)).rejects.toThrow(
      /plan_prices row\(s\) use currencies outside RWF\/USD/i,
    );
    expect(query).toHaveBeenCalledTimes(3);
  });
});
