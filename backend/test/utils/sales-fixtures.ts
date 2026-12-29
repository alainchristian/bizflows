import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { TenantFixture } from './tenant-fixtures.js';

/**
 * Converts a freshly-created lead into a customer with a real email
 * address -- there is no direct "create customer" endpoint (CLAUDE.md/Step
 * 5's design: customers only ever come from lead conversion). Shared by
 * the quotations and invoicing e2e suites.
 */
export async function createCustomer(
  app: INestApplication<App>,
  owner: TenantFixture,
  overrides: { email?: string; name?: string } = {},
) {
  const lead = await request(app.getHttpServer())
    .post('/api/v1/crm/leads')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({
      fullName: overrides.name ?? 'Jane Prospect',
      companyName: overrides.name ?? 'Acme Co',
      email: overrides.email ?? `customer-${randomUUID()}@example.com`,
    })
    .expect(201);

  const converted = await request(app.getHttpServer())
    .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .expect(201);

  return converted.body as { id: string; name: string; email: string };
}

export async function createCatalogItem(
  app: INestApplication<App>,
  owner: TenantFixture,
  overrides: { priceAmount?: number; currencyCode?: string; taxRuleId?: string | null } = {},
) {
  const created = await request(app.getHttpServer())
    .post('/api/v1/sales/catalog-items')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({
      name: 'Consulting Hour',
      type: 'service',
      priceAmount: overrides.priceAmount ?? 10000,
      currencyCode: overrides.currencyCode ?? 'USD',
      taxRuleId: overrides.taxRuleId ?? undefined,
    })
    .expect(201);

  return created.body as { id: string; priceAmount: number; currencyCode: string };
}

export async function createTaxRule(
  app: INestApplication<App>,
  owner: TenantFixture,
  overrides: { rateBasisPoints?: number; isInclusive?: boolean } = {},
) {
  const created = await request(app.getHttpServer())
    .post('/api/v1/sales/tax-rules')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({
      name: 'Sales Tax',
      rateBasisPoints: overrides.rateBasisPoints ?? 1000,
      isInclusive: overrides.isInclusive ?? false,
    })
    .expect(201);

  return created.body as { id: string; rateBasisPoints: number };
}

/** Create -> send -> accept a quotation in one call, for tests that only care about the resulting accepted quotation. */
export async function createAcceptedQuotation(
  app: INestApplication<App>,
  owner: TenantFixture,
  params: { customerId: string; catalogItemId: string; quantity?: number; currencyCode?: string },
) {
  const created = await request(app.getHttpServer())
    .post('/api/v1/sales/quotations')
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({
      customerId: params.customerId,
      currencyCode: params.currencyCode ?? 'USD',
      items: [{ catalogItemId: params.catalogItemId, quantity: params.quantity ?? 1 }],
    })
    .expect(201);

  await request(app.getHttpServer())
    .post(`/api/v1/sales/quotations/${created.body.id}/send`)
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .expect(201);

  const accepted = await request(app.getHttpServer())
    .post(`/api/v1/sales/quotations/${created.body.id}/accept`)
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .expect(201);

  return { id: created.body.id as string, ...accepted.body };
}
