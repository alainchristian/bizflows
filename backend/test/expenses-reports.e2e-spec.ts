import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { createCatalogItem } from './utils/sales-fixtures.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
} from './utils/tenant-fixtures.js';

describe('Expense Reports & CSV Export (INSTRUCTION-018 Part B e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  it('computes Money in minus money out (net of refunds), by-category totals, multi-currency separation, boundary dates, and formula-safe CSV export', async () => {
    const owner = await createOrganizationWithOwner(app, {
      countryCode: 'JP',
      baseCurrency: 'USD',
    });
    await dataSource.query(`UPDATE organizations SET timezone = 'Asia/Tokyo' WHERE id = $1`, [
      owner.organizationId,
    ]);
    const member = await inviteAndAcceptMember(app, owner, 'member');

    const cats = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; name: string }>;
    const rentCat = cats.find((c) => c.name === 'Rent')!;
    const softwareCat = cats.find((c) => c.name === 'Software')!;

    // Create customer + invoice + 2 payments (1 completed, 1 partially refunded) in 2026-03-01..2026-03-31 (Asia/Tokyo)
    const customer = (
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: 'Tokyo Client', email: 'tokyo@example.test' })
        .expect(201)
    ).body as { id: string };
    const item = await createCatalogItem(app, owner, { priceAmount: 100000, currencyCode: 'USD' });
    const inv = (
      await request(app.getHttpServer())
        .post('/api/v1/invoicing/invoices')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          customerId: customer.id,
          currencyCode: 'USD',
          dueDate: '2026-04-15',
          items: [{ catalogItemId: item.id, quantity: 1 }],
        })
        .expect(201)
    ).body as { id: string };
    await request(app.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${inv.id}/issue`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    // Payment 1: $600.00 (60000) on 2026-03-10T01:00:00+09:00
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: inv.id,
        amount: 60000,
        method: 'bank_transfer',
        paidAt: '2026-03-10T01:00:00+09:00',
      })
      .expect(201);

    // Payment 2: $200.00 (20000) refunded -> net collected = 60000
    const p2 = (
      await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          invoiceId: inv.id,
          amount: 20000,
          method: 'card',
          paidAt: '2026-03-12T05:00:00+09:00',
        })
        .expect(201)
    ).body as { id: string };
    await request(app.getHttpServer())
      .post(`/api/v1/payments/${p2.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Overpayment refund' })
      .expect(201);

    // Boundary dates in 2026-03-01 .. 2026-03-31:
    // - 2026-02-28 (day before period -> EXCLUDED)
    // - 2026-03-01 (first day -> INCLUDED once)
    // - 2026-03-31 (last day -> INCLUDED once)
    // - 2026-04-01 (day after period -> EXCLUDED)
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-02-28',
        categoryId: rentCat.id,
        description: 'Feb rent (outside period)',
        amount: 99999,
        currencyCode: 'USD',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-03-01',
        categoryId: rentCat.id,
        description: '=SUM(A1:A2) March rent',
        supplierName: '+Evil Landlord',
        amount: 25000,
        currencyCode: 'USD',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-03-31',
        categoryId: softwareCat.id,
        description: 'March SaaS',
        amount: 10000,
        currencyCode: 'USD',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-04-01',
        categoryId: softwareCat.id,
        description: 'April SaaS (outside period)',
        amount: 88888,
        currencyCode: 'USD',
      })
      .expect(201);

    // Voided expense inside period -> EXCLUDED from totals
    const voidedExp = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          expenseDate: '2026-03-15',
          categoryId: softwareCat.id,
          description: 'Voided entry',
          amount: 50000,
          currencyCode: 'USD',
        })
        .expect(201)
    ).body as { id: string };
    await request(app.getHttpServer())
      .post(`/api/v1/expenses/${voidedExp.id}/void`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Mistake' })
      .expect(200);

    // Separate currency (JPY, 0 decimals) — must NOT mix into USD totals
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-03-20',
        categoryId: rentCat.id,
        description: 'Tokyo office rent',
        amount: 120000,
        currencyCode: 'JPY',
      })
      .expect(201);

    // USD report for 2026-03-01 .. 2026-03-31
    const usdReport = (
      await request(app.getHttpServer())
        .get('/api/v1/reports/expenses?preset=custom&from=2026-03-01&to=2026-03-31&currencyCode=USD')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as {
      meta: { availableCurrencies: string[]; currencyCode: string };
      summary: {
        moneyCollected: { current: number };
        totalExpenses: { current: number };
        moneyInMinusMoneyOut: { label: string; amount: number };
        expenseCount: number;
      };
      byCategory: Array<{ categoryName: string; totalAmount: number; count: number }>;
    };

    expect(usdReport.meta.currencyCode).toBe('USD');
    expect(usdReport.meta.availableCurrencies).toContain('USD');
    expect(usdReport.meta.availableCurrencies).toContain('JPY');
    expect(usdReport.summary.moneyCollected.current).toBe(60000);
    expect(usdReport.summary.totalExpenses.current).toBe(35000);
    expect(usdReport.summary.moneyInMinusMoneyOut.label).toBe('Money in minus money out');
    expect(usdReport.summary.moneyInMinusMoneyOut.amount).toBe(25000);
    expect(usdReport.summary.expenseCount).toBe(2);
    expect(usdReport.byCategory).toEqual([
      expect.objectContaining({ categoryName: 'Rent', totalAmount: 25000, count: 1 }),
      expect.objectContaining({ categoryName: 'Software', totalAmount: 10000, count: 1 }),
    ]);

    // JPY report for same period (0 collected, 120000 spent -> -120000)
    const jpyReport = (
      await request(app.getHttpServer())
        .get('/api/v1/reports/expenses?preset=custom&from=2026-03-01&to=2026-03-31&currencyCode=JPY')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as {
      summary: {
        moneyCollected: { current: number };
        totalExpenses: { current: number };
        moneyInMinusMoneyOut: { amount: number };
      };
    };
    expect(jpyReport.summary.moneyCollected.current).toBe(0);
    expect(jpyReport.summary.totalExpenses.current).toBe(120000);
    expect(jpyReport.summary.moneyInMinusMoneyOut.amount).toBe(-120000);

    // Member is denied reports & export (403)
    await request(app.getHttpServer())
      .get('/api/v1/reports/expenses?preset=custom&from=2026-03-01&to=2026-03-31')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=expenses&preset=custom&from=2026-03-01&to=2026-03-31')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .expect(403);

    // CSV export for USD: BOM, formula-injection neutralized, exact rows
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=expenses&preset=custom&from=2026-03-01&to=2026-03-31&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const csvText = csvRes.text;
    expect(csvText.startsWith('\uFEFFDate,Category,Description,Supplier')).toBe(true);
    expect(csvText).toContain("'=SUM(A1:A2) March rent");
    expect(csvText).toContain("'+Evil Landlord");
    expect(csvText).toContain('250.00');
    expect(csvText).toContain('100.00');
    expect(csvText).not.toContain('Voided entry');
    expect(csvText).not.toContain('Feb rent');
    expect(csvText).not.toContain('April SaaS');

    // Keep dataSource referenced to confirm healthy connection
    expect(dataSource.isInitialized).toBe(true);
  });
});
