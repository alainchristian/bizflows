import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { buildCorsOptions } from '../src/common/config/cors.config.js';
import { MembershipRole } from '../src/common/memberships/membership-role.enum.js';
import { PlatformDataSourceService } from '../src/platform/platform-data-source.service.js';
import { REPORTS_EXPORT_MAX_ROWS } from '../src/reports/reports-export.service.js';
import { createCatalogItem, createCustomer } from './utils/sales-fixtures.js';
import { createOrganizationWithOwner, inviteAndAcceptMember } from './utils/tenant-fixtures.js';

/**
 * Minimal RFC 4180 CSV parser (handles CRLF, quoted fields, doubled quotes, embedded newlines).
 */
function parseCsv(raw: string): string[][] {
  const text = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

describe('Reports CSV Export (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.enableCors(buildCorsOptions());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function createAndSendInvoice(
    owner: Awaited<ReturnType<typeof createOrganizationWithOwner>>,
    opts: {
      customerId: string;
      catalogItemId: string;
      quantity?: number;
      dueDate?: string;
      currencyCode?: string;
    },
    targetApp: INestApplication<App> = app,
  ) {
    const created = await request(targetApp.getHttpServer())
      .post('/api/v1/invoicing/invoices')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        customerId: opts.customerId,
        currencyCode: opts.currencyCode ?? 'USD',
        dueDate: opts.dueDate ?? '2027-01-31',
        items: [{ catalogItemId: opts.catalogItemId, quantity: opts.quantity ?? 1 }],
      })
      .expect(201);

    await request(targetApp.getHttpServer())
      .post(`/api/v1/invoicing/invoices/${created.body.id}/send`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    return created.body as {
      id: string;
      number: number;
      subtotalAmount: number;
      taxTotalAmount: number;
      totalAmount: number;
    };
  }

  async function queryAuditLogsForOrg(organizationId: string, userId: string) {
    const dataSource = app.get(DataSource);
    const qr = dataSource.createQueryRunner();
    await qr.connect();
    try {
      await qr.query("SELECT set_config('app.current_org_id', $1, false)", [organizationId]);
      await qr.query("SELECT set_config('app.current_user_id', $1, false)", [userId]);
      return (await qr.query(
        `SELECT actor_user_id, action, entity_type, entity_id, new_value
         FROM audit_logs
         WHERE action = 'report.exported'
         ORDER BY created_at ASC`,
      )) as Array<{
        actor_user_id: string;
        action: string;
        entity_type: string;
        entity_id: string;
        new_value: Record<string, unknown>;
      }>;
    } finally {
      await qr.release();
    }
  }

  it('exports all 6 report types with BOM, CRLF, matching totals, filters, >1 page rows, RBAC, tenant isolation, suspension, and audit logs', async () => {
    const owner = await createOrganizationWithOwner(app);
    const otherOrg = await createOrganizationWithOwner(app);

    const member = await inviteAndAcceptMember(app, owner, MembershipRole.MEMBER);
    const admin = await inviteAndAcceptMember(app, owner, MembershipRole.ADMIN);

    // Tax rule (18% VAT)
    const taxRule = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/tax-rules')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: 'VAT 18%', rateBasisPoints: 1800, isInclusive: false })
        .expect(201)
    ).body as { id: string };

    const customerA = await createCustomer(app, owner, {
      name: 'Alpha Studio',
      email: 'billing@alpha.test',
    });
    const customerB = await createCustomer(app, owner, {
      name: 'Beta Logistics',
      email: 'finance@beta.test',
    });
    const otherCustomer = await createCustomer(app, otherOrg, {
      name: 'Secret Competitor Org',
      email: 'secret@other.test',
    });

    const usdItem = await createCatalogItem(app, owner, {
      priceAmount: 10000, // 100.00 USD
      currencyCode: 'USD',
      taxRuleId: taxRule.id,
    });
    const rwfItem = await createCatalogItem(app, owner, {
      priceAmount: 500000, // 5000.00 RWF
      currencyCode: 'RWF',
    });
    const otherItem = await createCatalogItem(app, otherOrg, {
      priceAmount: 999900,
      currencyCode: 'USD',
    });

    // Other org invoice (must NEVER appear in owner's exports)
    await createAndSendInvoice(otherOrg, {
      customerId: otherCustomer.id,
      catalogItemId: otherItem.id,
      currencyCode: 'USD',
    });

    // Create 28 USD invoices (> default pageSize 25) so we prove ALL matching rows are exported, not just 1 page
    const createdInvoices: Array<{ id: string; totalAmount: number }> = [];
    for (let i = 0; i < 28; i += 1) {
      const inv = await createAndSendInvoice(owner, {
        customerId: i < 26 ? customerA.id : customerB.id,
        catalogItemId: usdItem.id,
        currencyCode: 'USD',
        dueDate: i === 0 ? '2020-01-15' : '2027-06-30',
      });
      createdInvoices.push(inv);
    }

    // One RWF invoice (must be excluded when exporting USD, included when exporting RWF)
    await createAndSendInvoice(owner, {
      customerId: customerB.id,
      catalogItemId: rwfItem.id,
      currencyCode: 'RWF',
    });

    // Record a payment on invoice 0 and a payment + refund on invoice 1
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: createdInvoices[0].id,
        amount: createdInvoices[0].totalAmount,
        method: 'bank_transfer',
        providerReference: 'REF-001',
      })
      .expect(201);

    const pay2 = (
      await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          invoiceId: createdInvoices[1].id,
          amount: 5000,
          method: 'cash',
          providerReference: 'REF-002',
        })
        .expect(201)
    ).body as { id: string };

    await request(app.getHttpServer())
      .post(`/api/v1/payments/${pay2.id}/refund`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Duplicate' })
      .expect(201);

    // 1. RBAC: member gets 403, admin gets 200
    await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=this_month')
      .set('Authorization', `Bearer ${member.accessToken}`)
      .set('X-Organization-Id', owner.organizationId)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=this_month')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('X-Organization-Id', owner.organizationId)
      .expect(200);

    // 2. Pre-stream validation errors return JSON 400
    const badType = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=invalid_type')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(400);
    expect(badType.headers['content-type']).toMatch(/application\/json/);

    const badRange = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=custom&from=2026-12-31&to=2026-12-01')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(400);
    expect(badRange.headers['content-type']).toMatch(/application\/json/);

    // 3. Revenue export: >1 page (all 28 rows), matches JSON report summary, BOM + CRLF, tenant isolation
    const revJson = (
      await request(app.getHttpServer())
        .get('/api/v1/reports/revenue?preset=this_month&currencyCode=USD')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body;

    const revCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(revCsvRes.headers['content-type']).toMatch(/^text\/csv; charset=utf-8/i);
    expect(revCsvRes.headers['content-disposition']).toMatch(
      /^attachment; filename="bizflow-revenue-USD-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    expect(revCsvRes.text.startsWith('\uFEFF')).toBe(true);
    expect(revCsvRes.text).toContain('\r\n');
    expect(revCsvRes.text).not.toContain('Secret Competitor Org');

    const revRows = parseCsv(revCsvRes.text);
    // 1 header + 28 USD invoices (RWF invoice excluded, > 25 default pageSize)
    expect(revRows.length).toBe(29);
    const csvTotalCents = revRows
      .slice(1)
      .reduce((sum, r) => sum + Math.round(Number(r[7]) * 100), 0);
    expect(csvTotalCents).toBe(revJson.summary.invoicedTotal.current);

    // 4. Collections export (includes paid and refunded rows)
    const colCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=collections&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const colRows = parseCsv(colCsvRes.text);
    expect(colRows.length).toBe(3); // header + 2 payments
    expect(colCsvRes.text).toContain('REF-001');
    expect(colCsvRes.text).toContain('REF-002');

    // 5. Receivables & Receivables Aging exports (asof filename, totals match JSON summary)
    const recJson = (
      await request(app.getHttpServer())
        .get('/api/v1/reports/receivables?currencyCode=USD')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body;

    const recCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=receivables&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(recCsvRes.headers['content-disposition']).toMatch(
      /^attachment; filename="bizflow-receivables-USD-asof-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const recRows = parseCsv(recCsvRes.text);
    // 27 open USD invoices (invoice 0 was paid in full; invoice 1 payment was refunded)
    expect(recRows.length).toBe(28);
    const recOutstandingCents = recRows
      .slice(1)
      .reduce((sum, r) => sum + Math.round(Number(r[10]) * 100), 0);
    expect(recOutstandingCents).toBe(recJson.summary.totalOutstanding);

    const agingCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=receivables_aging&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(agingCsvRes.headers['content-disposition']).toMatch(
      /^attachment; filename="bizflow-receivables_aging-USD-asof-\d{4}-\d{2}-\d{2}\.csv"$/,
    );
    const agingRows = parseCsv(agingCsvRes.text);
    expect(agingRows.length).toBe(6); // header + 5 buckets
    const agingTotalCents = agingRows
      .slice(1)
      .reduce((sum, r) => sum + Math.round(Number(r[2]) * 100), 0);
    expect(agingTotalCents).toBe(recJson.summary.totalOutstanding);

    // 6. Customers export with search filter (search text MUST NOT appear in filename, headers, or audit_logs)
    const custCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=customers&preset=this_month&currencyCode=USD&search=Beta')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(custCsvRes.headers['content-disposition']).not.toContain('Beta');
    const custRows = parseCsv(custCsvRes.text);
    expect(custRows.length).toBe(2); // header + Beta Logistics only
    expect(custRows[1][0]).toBe('Beta Logistics');

    // 7. Taxes export matches JSON tax summary
    const taxJson = (
      await request(app.getHttpServer())
        .get('/api/v1/reports/taxes?preset=this_month&currencyCode=USD')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body;
    const taxCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=taxes&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const taxRows = parseCsv(taxCsvRes.text);
    expect(taxRows.length).toBe(29);
    const taxCsvTaxCents = taxRows
      .slice(1)
      .reduce((sum, r) => sum + Math.round(Number(r[5]) * 100), 0);
    expect(taxCsvTaxCents).toBe(taxJson.summary.taxAmount);

    // 8. Suspended organization can still export CSV (200)
    const platformDb = app.get(PlatformDataSourceService);
    await platformDb.query(
      `INSERT INTO organization_status (organization_id, status, reason, changed_at)
       VALUES ($1, 'suspended', 'E2E suspension check', now())
       ON CONFLICT (organization_id)
       DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
      [owner.organizationId],
    );
    await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=this_month&currencyCode=RWF')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    // 9. Audit log entries recorded (who, type, filters -- NEVER search text or row data)
    const logs = await queryAuditLogsForOrg(owner.organizationId, owner.userId);
    // 1 admin + 6 owner exports + 1 suspended export = 8 audit entries
    expect(logs.length).toBe(8);
    const customersLog = logs.find((l) => l.new_value?.type === 'customers');
    expect(customersLog).toBeDefined();
    expect(customersLog?.actor_user_id).toBe(owner.userId);
    expect(customersLog?.new_value).not.toHaveProperty('search');
    expect(JSON.stringify(customersLog?.new_value)).not.toContain('Beta');
  });

  it('neutralizes CSV formula injection in text cells and quotes commas, quotes, newlines, and accented names', async () => {
    const owner = await createOrganizationWithOwner(app);
    const item = await createCatalogItem(app, owner, { priceAmount: 2550, currencyCode: 'USD' });

    const dangerousCustomers = [
      { name: '=SUM(A1:A10)', email: 'eq@test.com' },
      { name: '+1+1', email: 'plus@test.com' },
      { name: '-cmd|calc', email: 'minus@test.com' },
      { name: '@evil', email: 'at@test.com' },
      { name: '\ttabbed', email: 'tab@test.com' },
      { name: '\rcarriage', email: 'cr@test.com' },
      { name: 'Café, "Kigali"\nÉlodie', email: 'accent@test.com' },
    ];

    const createdInvoiceIds: string[] = [];
    for (const c of dangerousCustomers) {
      const cust = await createCustomer(app, owner, c);
      const inv = await createAndSendInvoice(owner, {
        customerId: cust.id,
        catalogItemId: item.id,
        currencyCode: 'USD',
      });
      createdInvoiceIds.push(inv.id);
    }

    // Payment with formula-triggering providerReference
    await request(app.getHttpServer())
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        invoiceId: createdInvoiceIds[0],
        amount: 2550,
        method: 'bank_transfer',
        providerReference: '=HYPERLINK("http://evil")',
      })
      .expect(201);

    const revCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    const revRows = parseCsv(revCsv.text);
    const customerNames = revRows.slice(1).map((r) => r[1]);

    expect(customerNames).toContain("'=SUM(A1:A10)");
    expect(customerNames).toContain("'+1+1");
    expect(customerNames).toContain("'-cmd|calc");
    expect(customerNames).toContain("'@evil");
    expect(customerNames).toContain("'\ttabbed");
    expect(customerNames).toContain("'\rcarriage");
    expect(customerNames).toContain('Café, "Kigali"\nÉlodie');

    // Numeric amount column is plain 2-decimal and NOT prefixed with apostrophe
    for (const row of revRows.slice(1)) {
      expect(row[7]).toBe('25.50');
    }

    const colCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=collections&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const colRows = parseCsv(colCsv.text);
    expect(colRows[1][6]).toBe('\'=HYPERLINK("http://evil")');
  });

  it('E1, E2, E3, E4: exposes Content-Disposition via CORS, writes 0 for future daysOverdue, deduplicates >200 tied rows across export & pages, and holds no DB connection after handler returns', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'Tied Sort Customer' });

    // Bulk-insert 205 open invoices with IDENTICAL due_date (future: 2027-12-31) and IDENTICAL total_amount (10000)
    const dataSource = app.get(DataSource);
    const qr = dataSource.createQueryRunner();
    await qr.connect();
    const expectedIds: string[] = [];
    try {
      await qr.query("SELECT set_config('app.current_org_id', $1, false)", [owner.organizationId]);
      await qr.query("SELECT set_config('app.current_user_id', $1, false)", [owner.userId]);
      const inserted = (await qr.query(
        `INSERT INTO invoices (
           organization_id, customer_id, number_prefix, number, status, currency_code,
           subtotal_amount, tax_total_amount, total_amount, due_date, sent_at
         )
         SELECT
           $1::uuid, $2::uuid, 'INV-', gs, 'sent', 'USD',
           10000, 0, 10000, DATE '2027-12-31', NOW()
         FROM generate_series(1, 205) AS gs
         RETURNING id, number`,
        [owner.organizationId, customer.id],
      )) as Array<{ id: string; number: number }>;
      for (const r of inserted) expectedIds.push(r.id);
    } finally {
      await qr.release();
    }
    expect(expectedIds).toHaveLength(205);

    // E3: CORS exposes Content-Disposition to the browser
    const recCsvRes = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=receivables&currencyCode=USD')
      .set('Origin', 'http://localhost:5173')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);

    expect(recCsvRes.headers['access-control-expose-headers']).toContain('Content-Disposition');
    expect(recCsvRes.headers['content-disposition']).toMatch(
      /^attachment; filename="bizflow-receivables-USD-asof-\d{4}-\d{2}-\d{2}\.csv"$/,
    );

    // E2 & E4: Export contains all 205 unique invoice numbers exactly once, and future daysOverdue is 0 (never negative)
    const csvRows = parseCsv(recCsvRes.text).slice(1);
    expect(csvRows).toHaveLength(205);
    const exportedNumbers = new Set(csvRows.map((r) => r[0]));
    expect(exportedNumbers.size).toBe(205);
    for (const row of csvRows) {
      expect(row[5]).toBe('0');
    }

    // E2: On-screen pagination across pages 1..3 returns every invoiceId exactly once (zero duplicates, zero missing)
    const pagedIds: string[] = [];
    for (const page of [1, 2, 3]) {
      const pageRes = await request(app.getHttpServer())
        .get(`/api/v1/reports/receivables?currencyCode=USD&page=${page}&pageSize=100`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      for (const item of pageRes.body.items.data as Array<{ invoiceId: string }>) {
        pagedIds.push(item.invoiceId);
      }
    }
    expect(pagedIds).toHaveLength(205);
    expect(new Set(pagedIds).size).toBe(205);
    for (const id of expectedIds) {
      expect(pagedIds).toContain(id);
    }

    // E1: No bizflow_app DB connections left idle in transaction after the export handler returns
    const platformDb = app.get(PlatformDataSourceService);
    const [activity] = (await platformDb.query(
      `SELECT COUNT(*)::int AS idle_in_tx
       FROM pg_stat_activity
       WHERE usename = 'bizflow_app' AND state = 'idle in transaction'`,
    )) as Array<{ idle_in_tx: number }>;
    expect(activity.idle_in_tx).toBe(0);
  });

  it('E1 & E2: returns 400 asking for a narrower range when rows exceed injectable REPORTS_EXPORT_MAX_ROWS', async () => {
    const limitedModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(REPORTS_EXPORT_MAX_ROWS)
      .useValue(5)
      .compile();

    const limitedApp = limitedModule.createNestApplication();
    limitedApp.setGlobalPrefix('api/v1');
    limitedApp.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await limitedApp.init();

    try {
      const owner = await createOrganizationWithOwner(limitedApp);
      const customer = await createCustomer(limitedApp, owner, { name: 'Limit Co' });
      const item = await createCatalogItem(limitedApp, owner, { priceAmount: 5000 });

      for (let i = 0; i < 6; i += 1) {
        await createAndSendInvoice(
          owner,
          {
            customerId: customer.id,
            catalogItemId: item.id,
            currencyCode: 'USD',
          },
          limitedApp,
        );
      }

      const res = await request(limitedApp.getHttpServer())
        .get('/api/v1/reports/export?type=revenue&preset=this_month&currencyCode=USD')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);

      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(String(res.body.message)).toMatch(/narrower date range/i);
    } finally {
      await limitedApp.close();
    }
  });

  it('Part A: formats invoice numbers 7, 9999, 10000, and 12345 without truncation across every report list and CSV export', async () => {
    const owner = await createOrganizationWithOwner(app);
    const customer = await createCustomer(app, owner, { name: 'High Number Customer' });

    const taxRule = (
      await request(app.getHttpServer())
        .post('/api/v1/sales/tax-rules')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: 'VAT 18%', rateBasisPoints: 1800, isInclusive: false })
        .expect(201)
    ).body as { id: string };

    const item = await createCatalogItem(app, owner, {
      priceAmount: 10000,
      currencyCode: 'USD',
      taxRuleId: taxRule.id,
    });

    const targetNumbers = [7, 9999, 10000, 12345];
    const expectedLabels = ['INV-0007', 'INV-9999', 'INV-10000', 'INV-12345'];
    const dataSource = app.get(DataSource);

    for (const num of targetNumbers) {
      const inv = await createAndSendInvoice(owner, {
        customerId: customer.id,
        catalogItemId: item.id,
        currencyCode: 'USD',
        dueDate: '2027-06-30',
      });

      // Update invoice number to the target boundary value
      const qr = dataSource.createQueryRunner();
      await qr.connect();
      try {
        await qr.query("SELECT set_config('app.current_org_id', $1, false)", [
          owner.organizationId,
        ]);
        await qr.query("SELECT set_config('app.current_user_id', $1, false)", [owner.userId]);
        await qr.query(`UPDATE invoices SET number = $1, number_prefix = 'INV-' WHERE id = $2`, [
          num,
          inv.id,
        ]);
      } finally {
        await qr.release();
      }

      // Record a partial payment so each invoice appears in collections AND stays open in receivables
      await request(app.getHttpServer())
        .post('/api/v1/payments')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          invoiceId: inv.id,
          amount: 1000,
          method: 'bank_transfer',
        })
        .expect(201);
    }

    // 1. Overview recentActivity (includes both invoice and payment references)
    const overviewRes = await request(app.getHttpServer())
      .get('/api/v1/reports/overview?preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const overviewRefs = (overviewRes.body.recentActivity as Array<{ reference: string }>).map(
      (a) => a.reference,
    );
    for (const label of expectedLabels) {
      expect(overviewRefs).toContain(label);
    }

    // 2. Revenue JSON & CSV
    const revRes = await request(app.getHttpServer())
      .get('/api/v1/reports/revenue?preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const revNums = (revRes.body.items.data as Array<{ invoiceNumber: string }>).map(
      (r) => r.invoiceNumber,
    );
    for (const label of expectedLabels) expect(revNums).toContain(label);

    const revCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=revenue&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const revCsvNums = parseCsv(revCsv.text)
      .slice(1)
      .map((r) => r[0]);
    for (const label of expectedLabels) expect(revCsvNums).toContain(label);

    // 3. Collections JSON & CSV
    const colRes = await request(app.getHttpServer())
      .get('/api/v1/reports/collections?preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const colNums = (colRes.body.items.data as Array<{ invoiceNumber: string }>).map(
      (r) => r.invoiceNumber,
    );
    for (const label of expectedLabels) expect(colNums).toContain(label);

    const colCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=collections&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const colCsvNums = parseCsv(colCsv.text)
      .slice(1)
      .map((r) => r[0]);
    for (const label of expectedLabels) expect(colCsvNums).toContain(label);

    // 4. Receivables JSON & CSV
    const recRes = await request(app.getHttpServer())
      .get('/api/v1/reports/receivables?currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const recNums = (recRes.body.items.data as Array<{ invoiceNumber: string }>).map(
      (r) => r.invoiceNumber,
    );
    for (const label of expectedLabels) expect(recNums).toContain(label);

    const recCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=receivables&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const recCsvNums = parseCsv(recCsv.text)
      .slice(1)
      .map((r) => r[0]);
    for (const label of expectedLabels) expect(recCsvNums).toContain(label);

    // 5. Taxes JSON & CSV
    const taxRes = await request(app.getHttpServer())
      .get('/api/v1/reports/taxes?preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const taxNums = (taxRes.body.items.data as Array<{ invoiceNumber: string }>).map(
      (r) => r.invoiceNumber,
    );
    for (const label of expectedLabels) expect(taxNums).toContain(label);

    const taxCsv = await request(app.getHttpServer())
      .get('/api/v1/reports/export?type=taxes&preset=this_month&currencyCode=USD')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const taxCsvNums = parseCsv(taxCsv.text)
      .slice(1)
      .map((r) => r[0]);
    for (const label of expectedLabels) expect(taxCsvNums).toContain(label);
  });
});
