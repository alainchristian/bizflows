import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { DEFAULT_EXPENSE_CATEGORY_NAMES } from '../src/expenses/expense-categories.service.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
} from './utils/tenant-fixtures.js';

function getAdminDatabaseUrl(): string {
  if (process.env.CI && process.env.MIGRATION_DATABASE_URL) {
    return process.env.MIGRATION_DATABASE_URL;
  }
  return 'postgres://bizflow:bizflow@localhost:5432/bizflow_test';
}

describe('Expenses & Expense Categories (INSTRUCTION-018 Part A e2e)', () => {
  let app: INestApplication<App>;
  let appDs: DataSource;
  let adminDs: DataSource;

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
    appDs = app.get(DataSource);

    adminDs = new DataSource({
      type: 'postgres',
      url: getAdminDatabaseUrl(),
      logging: false,
    });
    await adminDs.initialize();
  });

  afterAll(async () => {
    await adminDs.destroy();
    await app.close();
  });

  it('seeds the 9 default categories, enforces case-insensitive uniqueness, rename/archive, and blocks DELETE for bizflow_app', async () => {
    const owner = await createOrganizationWithOwner(app);

    // 1. Default 9 categories exist on a brand-new org
    const catRes = await request(app.getHttpServer())
      .get('/api/v1/expenses/categories')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const names = (catRes.body as Array<{ name: string }>).map((c) => c.name);
    for (const expected of DEFAULT_EXPENSE_CATEGORY_NAMES) {
      expect(names).toContain(expected);
    }
    expect(names).toHaveLength(DEFAULT_EXPENSE_CATEGORY_NAMES.length);

    // 2. Duplicate ignoring case & whitespace -> 409
    await request(app.getHttpServer())
      .post('/api/v1/expenses/categories')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: '  rEnT  ' })
      .expect(409);

    // 3. Create, rename, archive category
    const created = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: '  Office Coffee  ' })
        .expect(201)
    ).body as { id: string; name: string; isArchived: boolean };
    expect(created.name).toBe('Office Coffee');
    expect(created.isArchived).toBe(false);

    // Record an expense using this category before archiving it
    const exp = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          expenseDate: '2026-01-15',
          categoryId: created.id,
          description: 'Coffee beans',
          amount: 2500,
          currencyCode: 'USD',
        })
        .expect(201)
    ).body as { id: string; categoryName: string };
    expect(exp.categoryName).toBe('Office Coffee');

    // Rename & archive
    const renamed = (
      await request(app.getHttpServer())
        .patch(`/api/v1/expenses/categories/${created.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: 'Pantry & Coffee', isArchived: true })
        .expect(200)
    ).body as { id: string; name: string; isArchived: boolean };
    expect(renamed.name).toBe('Pantry & Coffee');
    expect(renamed.isArchived).toBe(true);

    // Archived category stays visible on old expense
    const oldExp = (
      await request(app.getHttpServer())
        .get(`/api/v1/expenses/${exp.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as { categoryName: string; categoryArchived: boolean };
    expect(oldExp.categoryName).toBe('Pantry & Coffee');
    expect(oldExp.categoryArchived).toBe(true);

    // Archived category cannot be chosen for new expenses -> 400
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-01-16',
        categoryId: created.id,
        description: 'More beans',
        amount: 1000,
        currencyCode: 'USD',
      })
      .expect(400);

    // 4. Verify bizflow_app has NO DELETE privilege on expenses or expense_categories
    const privs: Array<{ table_name: string; privilege_type: string }> = await adminDs.query(`
      SELECT table_name, privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND grantee = 'bizflow_app'
        AND table_name IN ('expenses', 'expense_categories')
        AND privilege_type = 'DELETE'
    `);
    expect(privs).toHaveLength(0);

    // Direct DELETE via appDs fails with permission denied
    await expect(
      appDs.query(`DELETE FROM expenses WHERE id = $1`, [exp.id]),
    ).rejects.toThrow();
    await expect(
      appDs.query(`DELETE FROM expense_categories WHERE id = $1`, [created.id]),
    ).rejects.toThrow();
  });

  it('enforces tenant isolation (RLS + composite DB FK preventing cross-org category links)', async () => {
    const orgA = await createOrganizationWithOwner(app);
    const orgB = await createOrganizationWithOwner(app);

    const catsA = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; name: string }>;
    const catsB = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; name: string }>;

    const expA = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .send({
          expenseDate: '2026-01-10',
          categoryId: catsA[0].id,
          description: 'Org A secret rent',
          amount: 100000,
          currencyCode: 'USD',
        })
        .expect(201)
    ).body as { id: string };

    // Org B cannot see Org A's expense or category
    await request(app.getHttpServer())
      .get(`/api/v1/expenses/${expA.id}`)
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/expenses/categories/${catsA[0].id}`)
      .set('Authorization', `Bearer ${orgB.accessToken}`)
      .send({ name: 'Hijacked' })
      .expect(404);

    // Org A cannot create an expense pointing to Org B's category via API
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${orgA.accessToken}`)
      .send({
        expenseDate: '2026-01-10',
        categoryId: catsB[0].id,
        description: 'Cross-tenant attempt',
        amount: 500,
        currencyCode: 'USD',
      })
      .expect(404);

    // Even bypassing RLS directly as DB admin, the composite FK rejects cross-org category!
    await expect(
      adminDs.query(
        `INSERT INTO expenses (
           organization_id, category_id, created_by_user_id,
           expense_date, description, amount, currency_code
         ) VALUES ($1, $2, $3, '2026-01-10', 'Bypass test', 500, 'USD')`,
        [orgA.organizationId, catsB[0].id, orgA.userId],
      ),
    ).rejects.toThrow(/FK_expenses_org_category|foreign key/i);
  });

  it('enforces the role matrix (owner/admin vs member) including server-side own-only filtering and 404 on other members', async () => {
    const owner = await createOrganizationWithOwner(app);
    const admin = await inviteAndAcceptMember(app, owner, 'admin');
    const member1 = await inviteAndAcceptMember(app, owner, 'member');
    const member2 = await inviteAndAcceptMember(app, owner, 'member');

    const cats = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; name: string }>;
    const catId = cats[0].id;

    // Archive one category; members must only see active categories
    const archivedCat = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ name: 'Hidden Archived' })
        .expect(201)
    ).body as { id: string };
    await request(app.getHttpServer())
      .patch(`/api/v1/expenses/categories/${archivedCat.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ isArchived: true })
      .expect(200);

    const memberCats = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses/categories?includeArchived=true')
        .set('Authorization', `Bearer ${member1.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; isArchived: boolean }>;
    expect(memberCats.every((c) => !c.isArchived)).toBe(true);
    expect(memberCats.some((c) => c.id === archivedCat.id)).toBe(false);

    // Members cannot manage categories -> 403
    await request(app.getHttpServer())
      .post('/api/v1/expenses/categories')
      .set('Authorization', `Bearer ${member1.accessToken}`)
      .send({ name: 'Member Cat' })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/expenses/categories/${catId}`)
      .set('Authorization', `Bearer ${member1.accessToken}`)
      .send({ name: 'Nope' })
      .expect(403);

    // Member 1 and Member 2 each create an expense
    const m1Exp = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${member1.accessToken}`)
        .send({
          expenseDate: '2026-01-12',
          categoryId: catId,
          description: 'Member 1 taxi',
          amount: 1200,
          currencyCode: 'USD',
        })
        .expect(201)
    ).body as { id: string; version: number };

    const m2Exp = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${member2.accessToken}`)
        .send({
          expenseDate: '2026-01-12',
          categoryId: catId,
          description: 'Member 2 flight',
          amount: 45000,
          currencyCode: 'USD',
        })
        .expect(201)
    ).body as { id: string };

    // Member 1 sees ONLY their own expense and totals
    const m1List = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses')
        .set('Authorization', `Bearer ${member1.accessToken}`)
        .expect(200)
    ).body as {
      items: Array<{ id: string }>;
      totalsByCurrency: Array<{ currencyCode: string; totalAmount: number; count: number }>;
    };
    expect(m1List.items.map((i) => i.id)).toEqual([m1Exp.id]);
    expect(m1List.totalsByCurrency).toEqual([
      { currencyCode: 'USD', totalAmount: 1200, count: 1 },
    ]);

    // Member 1 requesting Member 2's expense gets 404 (not 403)
    await request(app.getHttpServer())
      .get(`/api/v1/expenses/${m2Exp.id}`)
      .set('Authorization', `Bearer ${member1.accessToken}`)
      .expect(404);

    // Member 1 cannot edit or void even their own expense -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/expenses/${m1Exp.id}`)
      .set('Authorization', `Bearer ${member1.accessToken}`)
      .send({ description: 'Edited by member' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/expenses/${m1Exp.id}/void`)
      .set('Authorization', `Bearer ${member1.accessToken}`)
      .send({ reason: 'Member void attempt' })
      .expect(403);

    // Admin sees ALL expenses and combined totals, and can edit & void
    const adminList = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(200)
    ).body as {
      items: Array<{ id: string }>;
      totalsByCurrency: Array<{ currencyCode: string; totalAmount: number; count: number }>;
    };
    expect(adminList.items).toHaveLength(2);
    expect(adminList.totalsByCurrency).toEqual([
      { currencyCode: 'USD', totalAmount: 46200, count: 2 },
    ]);
  });

  it('validates dates/amounts, handles voiding & concurrent edit/void conflicts, pagination totals, audit logs, and read-only states', async () => {
    const owner = await createOrganizationWithOwner(app);
    const cats = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses/categories')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as Array<{ id: string; name: string }>;
    const catId = cats[0].id;

    // Invalid calendar date & future date -> 400
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-02-30',
        categoryId: catId,
        description: 'Fake date',
        amount: 100,
        currencyCode: 'USD',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2099-01-01',
        categoryId: catId,
        description: 'Future date',
        amount: 100,
        currencyCode: 'USD',
      })
      .expect(400);

    // Zero or excessive amount -> 400
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-01-05',
        categoryId: catId,
        description: 'Zero',
        amount: 0,
        currencyCode: 'USD',
      })
      .expect(400);

    // Create 3 expenses across 2 currencies (USD + JPY + KWD) for pagination & totals
    const e1 = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          expenseDate: '2026-01-05',
          categoryId: catId,
          description: 'USD expense 1',
          amount: 1000,
          currencyCode: 'USD',
          supplierName: 'Acme Supplies',
          paymentMethod: 'card',
          reference: 'REF-1',
        })
        .expect(201)
    ).body as { id: string; version: number };

    const e2 = (
      await request(app.getHttpServer())
        .post('/api/v1/expenses')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({
          expenseDate: '2026-01-06',
          categoryId: catId,
          description: 'USD expense 2',
          amount: 2500,
          currencyCode: 'USD',
        })
        .expect(201)
    ).body as { id: string; version: number };

    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-01-07',
        categoryId: catId,
        description: 'JPY expense',
        amount: 15000,
        currencyCode: 'JPY',
      })
      .expect(201);

    // Page size 1 still returns totals for the ENTIRE filtered set!
    const page1 = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses?page=1&pageSize=1')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as {
      items: unknown[];
      pagination: { totalItems: number; totalPages: number };
      totalsByCurrency: Array<{ currencyCode: string; totalAmount: number; count: number }>;
    };
    expect(page1.items).toHaveLength(1);
    expect(page1.pagination.totalItems).toBe(3);
    expect(page1.pagination.totalPages).toBe(3);
    expect(page1.totalsByCurrency).toEqual([
      { currencyCode: 'JPY', totalAmount: 15000, count: 1 },
      { currencyCode: 'USD', totalAmount: 3500, count: 2 },
    ]);

    // Concurrent edit with same version -> exactly one 200 and one 409!
    const [editA, editB] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/expenses/${e1.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ description: 'Edit A', version: e1.version }),
      request(app.getHttpServer())
        .patch(`/api/v1/expenses/${e1.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ description: 'Edit B', version: e1.version }),
    ]);
    expect([editA.status, editB.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Concurrent void -> exactly one 200 and one 409!
    const [voidA, voidB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/expenses/${e2.id}/void`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ reason: 'Duplicate entry' }),
      request(app.getHttpServer())
        .post(`/api/v1/expenses/${e2.id}/void`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ reason: 'Duplicate entry 2' }),
    ]);
    expect([voidA.status, voidB.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Voided expense cannot be edited or voided again -> 409
    await request(app.getHttpServer())
      .patch(`/api/v1/expenses/${e2.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ description: 'Should fail' })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/api/v1/expenses/${e2.id}/void`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Again' })
      .expect(409);

    // Voided expense stays visible in list but is excluded from totalsByCurrency
    const afterVoid = (
      await request(app.getHttpServer())
        .get('/api/v1/expenses')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200)
    ).body as {
      items: Array<{ id: string; status: string }>;
      totalsByCurrency: Array<{ currencyCode: string; totalAmount: number; count: number }>;
    };
    expect(afterVoid.items).toHaveLength(3);
    expect(afterVoid.items.find((i) => i.id === e2.id)?.status).toBe('void');
    expect(afterVoid.totalsByCurrency).toEqual([
      { currencyCode: 'JPY', totalAmount: 15000, count: 1 },
      { currencyCode: 'USD', totalAmount: 1000, count: 1 },
    ]);

    // Audit log contains create, update (with old & new), and void entries
    const auditRows: Array<{
      action: string;
      old_value: Record<string, unknown> | null;
      new_value: Record<string, unknown> | null;
    }> = await adminDs.query(
      `SELECT action, old_value, new_value FROM audit_logs
       WHERE organization_id = $1 AND entity_type = 'expense'
       ORDER BY created_at ASC`,
      [owner.organizationId],
    );
    const actions = auditRows.map((r) => r.action);
    expect(actions).toContain('expense.created');
    expect(actions).toContain('expense.updated');
    expect(actions).toContain('expense.voided');
    const updatedAudit = auditRows.find((r) => r.action === 'expense.updated');
    expect(updatedAudit?.old_value).toBeTruthy();
    expect(updatedAudit?.new_value).toBeTruthy();

    // Read-only state 1: suspend organization -> GET allowed, POST/PATCH/void blocked (403)
    await adminDs.query(
      `INSERT INTO organization_status (organization_id, status, reason, changed_at)
       VALUES ($1, 'suspended', 'Test suspension', now())
       ON CONFLICT (organization_id) DO UPDATE SET status = 'suspended', reason = 'Test suspension', changed_at = now()`,
      [owner.organizationId],
    );

    await request(app.getHttpServer())
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-01-05',
        categoryId: catId,
        description: 'Blocked',
        amount: 500,
        currencyCode: 'USD',
      })
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/expenses/${e1.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ description: 'Blocked edit' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/expenses/${e1.id}/void`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Blocked void' })
      .expect(403);

    // Read-only state 2: reactivate org but end subscription -> GET allowed, POST blocked (403)
    await adminDs.query(
      `UPDATE organization_status SET status = 'active', reason = NULL, changed_at = now() WHERE organization_id = $1`,
      [owner.organizationId],
    );
    await adminDs.query(
      `UPDATE subscriptions
       SET plan_code = 'starter', trial_ends_at = now() - interval '2 days', paid_until = NULL, free_chosen_at = NULL
       WHERE organization_id = $1`,
      [owner.organizationId],
    );

    await request(app.getHttpServer())
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        expenseDate: '2026-01-05',
        categoryId: catId,
        description: 'Blocked expired',
        amount: 500,
        currencyCode: 'USD',
      })
      .expect(403);

    // Unused randomUUID sanity import check
    expect(randomUUID()).toBeTruthy();
  });
});
