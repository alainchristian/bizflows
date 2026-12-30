import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { MemoryStorageProvider } from './../src/common/storage/memory-storage.provider.js';
import { STORAGE_PROVIDER } from './../src/common/storage/storage-provider.interface.js';
import { PlatformDataSourceService } from './../src/platform/platform-data-source.service.js';
import { expectTenantIsolation } from './utils/expect-tenant-isolation.js';
import { createCatalogItem } from './utils/sales-fixtures.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
  TenantFixture,
} from './utils/tenant-fixtures.js';

describe('CRM: Leads & Customers (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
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
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Leads', () => {
    it('creates a lead and lists it back', async () => {
      const owner = await createOrganizationWithOwner(app);

      const created = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ fullName: 'Jane Prospect', companyName: 'Acme Co', source: 'referral' })
        .expect(201);

      expect(created.body).toMatchObject({
        fullName: 'Jane Prospect',
        companyName: 'Acme Co',
        source: 'referral',
        status: 'new',
      });

      const list = await request(app.getHttpServer())
        .get('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      expect(list.body.map((l: { id: string }) => l.id)).toContain(created.body.id);
    });

    it('rejects a lead with no full name', async () => {
      const owner = await createOrganizationWithOwner(app);

      await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ fullName: '' })
        .expect(400);
    });
  });

  describe('Lead conversion', () => {
    it('converts a lead into a customer, preserving the link both ways', async () => {
      const owner = await createOrganizationWithOwner(app);
      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ fullName: 'Jane Prospect', companyName: 'Acme Co', email: 'jane@acme.com' })
        .expect(201);

      const customer = await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      expect(customer.body).toMatchObject({
        name: 'Acme Co',
        email: 'jane@acme.com',
        convertedFromLeadId: lead.body.id,
      });

      const reloadedLead = await request(app.getHttpServer())
        .get(`/api/v1/crm/leads/${lead.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      // The lead itself is never deleted or overwritten -- source/history
      // survive conversion, just marked and linked to the new customer.
      expect(reloadedLead.body).toMatchObject({
        fullName: 'Jane Prospect',
        companyName: 'Acme Co',
        status: 'converted',
        convertedCustomerId: customer.body.id,
      });
    });

    it('refuses to convert the same lead twice', async () => {
      const owner = await createOrganizationWithOwner(app);
      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ fullName: 'Once Only' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(409);
    });
  });

  describe('Customer notes & contacts', () => {
    it('adds a note and a contact, both reflected in the customer detail view', async () => {
      const owner = await createOrganizationWithOwner(app);
      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ fullName: 'Prospect' })
        .expect(201);
      const customer = await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/customers/${customer.body.id}/notes`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ body: 'Had a great first call.' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/customers/${customer.body.id}/contacts`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ fullName: 'Bob Buyer', email: 'bob@acme.com' })
        .expect(201);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/crm/customers/${customer.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      expect(detail.body.notes).toHaveLength(1);
      expect(detail.body.notes[0]).toMatchObject({ body: 'Had a great first call.' });
      expect(detail.body.contacts).toHaveLength(1);
      expect(detail.body.contacts[0]).toMatchObject({ fullName: 'Bob Buyer' });
    });
  });

  describe('Permission enforcement', () => {
    it('lets a Member create and view leads/customers, but denies converting (owner/admin only)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');

      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({ fullName: 'Member Lead' })
        .expect(201);

      await request(app.getHttpServer())
        .get('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${member.accessToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .expect(403);

      // The same action from the owner succeeds -- proving the 403 above
      // is the permission check working, not a broken route.
      await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(201);
    });

    it('lets an Admin convert a lead', async () => {
      const owner = await createOrganizationWithOwner(app);
      const admin = await inviteAndAcceptMember(app, owner, 'admin');

      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ fullName: 'Admin Lead' })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(201);
    });
  });

  describe('Tenant isolation', () => {
    let orgA: TenantFixture;
    let orgB: TenantFixture;

    beforeAll(async () => {
      orgA = await createOrganizationWithOwner(app, { organizationName: 'CRM Org A' });
      orgB = await createOrganizationWithOwner(app, { organizationName: 'CRM Org B' });
    });

    it("refuses org A's owner access to org B's leads via X-Organization-Id", async () => {
      await expectTenantIsolation(app, {
        method: 'get',
        path: '/api/v1/crm/leads',
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
      });
    });

    it("refuses org A's owner from creating a lead in org B", async () => {
      await expectTenantIsolation(app, {
        method: 'post',
        path: '/api/v1/crm/leads',
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
        body: { fullName: 'Cross Tenant Lead' },
      });
    });

    it("refuses org A's owner from converting a lead by naming org B", async () => {
      await expectTenantIsolation(app, {
        method: 'post',
        path: `/api/v1/crm/leads/${randomUUID()}/convert`,
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
      });
    });

    it("a customer belonging to org B is invisible to org A even without header spoofing (RLS, not just the guard)", async () => {
      const lead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .send({ fullName: 'Org B Prospect' })
        .expect(201);
      const customer = await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${lead.body.id}/convert`)
        .set('Authorization', `Bearer ${orgB.accessToken}`)
        .expect(201);

      // orgA's owner, operating validly in their OWN org context (no
      // spoofed header at all), tries to fetch org B's customer by id.
      await request(app.getHttpServer())
        .get(`/api/v1/crm/customers/${customer.body.id}`)
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .expect(404);
    });
  });

  describe('INSTRUCTION-012 Part B: Add and edit customers', () => {
    async function queryCustomerAuditLogs(organizationId: string, userId: string, entityId: string) {
      const ds = app.get(DataSource);
      const qr = ds.createQueryRunner();
      await qr.connect();
      try {
        await qr.query("SELECT set_config('app.current_org_id', $1, false)", [organizationId]);
        await qr.query("SELECT set_config('app.current_user_id', $1, false)", [userId]);
        return (await qr.query(
          `SELECT action, actor_user_id, old_value, new_value
           FROM audit_logs
           WHERE entity_type = 'customer' AND entity_id = $1
           ORDER BY created_at ASC`,
          [entityId],
        )) as Array<{
          action: string;
          actor_user_id: string;
          old_value: Record<string, unknown> | null;
          new_value: Record<string, unknown>;
        }>;
      } finally {
        await qr.release();
      }
    }

    it('creates and edits customers with trimmed fields, clears email/phone, rejects blank/unknown fields, writes audit logs, and leaves issued PDFs unchanged', async () => {
      const org = await createOrganizationWithOwner(app, { organizationName: 'Part B Customers Co' });
      const otherOrg = await createOrganizationWithOwner(app, { organizationName: 'Part B Foreign Co' });

      // Blank name -> 400
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: '   ' })
        .expect(400);

      // Invalid email -> 400
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: 'Valid Name', email: 'not-an-email' })
        .expect(400);

      // Unknown fields (organizationId, id, convertedFromLeadId) -> 400
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: 'Bad Extra', organizationId: otherOrg.organizationId })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: 'Bad Extra 2', id: randomUUID() })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: 'Bad Extra 3', convertedFromLeadId: randomUUID() })
        .expect(400);

      // Create customer directly with trimmed name and optional email/phone
      const created = await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          name: '  Direct Client LLC  ',
          email: '  billing@direct.test  ',
          phone: ' +1 555 0100 ',
        })
        .expect(201);

      expect(created.body).toMatchObject({
        name: 'Direct Client LLC',
        email: 'billing@direct.test',
        phone: '+1 555 0100',
        convertedFromLeadId: null,
      });
      const customerId = created.body.id as string;

      // Issue an invoice + PDF for this customer BEFORE editing
      const item = await createCatalogItem(app, org, { priceAmount: 10000, currencyCode: 'USD' });
      const inv = (
        await request(app.getHttpServer())
          .post('/api/v1/invoicing/invoices')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            customerId,
            currencyCode: 'USD',
            dueDate: '2027-06-30',
            items: [{ catalogItemId: item.id, quantity: 1 }],
          })
          .expect(201)
      ).body as { id: string };
      const sentInv = (
        await request(app.getHttpServer())
          .post(`/api/v1/invoicing/invoices/${inv.id}/send`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(201)
      ).body as { pdfStorageKey: string };
      const storage = app.get<MemoryStorageProvider>(STORAGE_PROVIDER);
      const pdfBefore = Buffer.from(await storage.download(sentInv.pdfStorageKey));

      // Edit customer: update name and clear email & phone
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/customers/${customerId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: '   ' })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/customers/${customerId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ organizationId: otherOrg.organizationId })
        .expect(400);

      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/crm/customers/${customerId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: '  Renamed Client LLC ', email: null, phone: '' })
        .expect(200);
      expect(updated.body).toMatchObject({
        id: customerId,
        name: 'Renamed Client LLC',
        email: null,
        phone: null,
      });

      // Issued PDF bytes and storage key are completely unchanged
      const invAfter = (
        await request(app.getHttpServer())
          .get(`/api/v1/invoicing/invoices/${inv.id}`)
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(200)
      ).body as { pdfStorageKey: string };
      expect(invAfter.pdfStorageKey).toBe(sentInv.pdfStorageKey);
      expect((await storage.download(sentInv.pdfStorageKey)).equals(pdfBefore)).toBe(true);

      // Audit logs record both create and update with old and new values
      const logs = await queryCustomerAuditLogs(org.organizationId, org.userId, customerId);
      expect(logs).toHaveLength(2);
      expect(logs[0]).toMatchObject({
        action: 'customer.created',
        actor_user_id: org.userId,
        old_value: null,
        new_value: {
          name: 'Direct Client LLC',
          email: 'billing@direct.test',
          phone: '+1 555 0100',
        },
      });
      expect(logs[1]).toMatchObject({
        action: 'customer.updated',
        actor_user_id: org.userId,
        old_value: {
          name: 'Direct Client LLC',
          email: 'billing@direct.test',
          phone: '+1 555 0100',
        },
        new_value: {
          name: 'Renamed Client LLC',
          email: null,
          phone: null,
        },
      });

      // Foreign organization cannot edit this customer -> 404
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/customers/${customerId}`)
        .set('Authorization', `Bearer ${otherOrg.accessToken}`)
        .send({ name: 'Hijacked' })
        .expect(404);

      // Suspended organization cannot create or edit customers -> 403 ORGANIZATION_SUSPENDED
      const platformDb = app.get(PlatformDataSourceService);
      await platformDb.query(
        `INSERT INTO organization_status (organization_id, status, reason, changed_at)
         VALUES ($1, 'suspended', 'Part B suspension check', now())
         ON CONFLICT (organization_id)
         DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
        [org.organizationId],
      );
      const suspCreate = await request(app.getHttpServer())
        .post('/api/v1/crm/customers')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: 'Blocked While Suspended' })
        .expect(403);
      expect(suspCreate.body.code).toBe('ORGANIZATION_SUSPENDED');

      const suspEdit = await request(app.getHttpServer())
        .patch(`/api/v1/crm/customers/${customerId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ name: 'Blocked Edit' })
        .expect(403);
      expect(suspEdit.body.code).toBe('ORGANIZATION_SUSPENDED');
    });
  });

  describe('lead editing, audit log, converted-lead lock & tenant/suspension checks (Part C)', () => {
    async function queryLeadAuditLogs(organizationId: string, userId: string, leadId: string) {
      const ds = app.get(DataSource);
      return ds.transaction(async (manager) => {
        await manager.query(`SELECT set_config('app.current_org_id', $1, true)`, [
          organizationId,
        ]);
        await manager.query(`SELECT set_config('app.current_user_id', $1, true)`, [userId]);
        return manager.query<
          Array<{
            action: string;
            actor_user_id: string | null;
            old_value: Record<string, unknown> | null;
            new_value: Record<string, unknown> | null;
          }>
        >(
          `SELECT action, actor_user_id, old_value, new_value
           FROM audit_logs
           WHERE entity_type = 'lead' AND entity_id = $1
           ORDER BY created_at ASC`,
          [leadId],
        );
      });
    }

    it('edits a non-converted lead, clears optional fields, writes audit log, locks converted leads (409), and enforces tenant/suspension checks', async () => {
      const org = await createOrganizationWithOwner(app);
      const otherOrg = await createOrganizationWithOwner(app);

      const created = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          fullName: 'Original Prospect',
          companyName: 'Old Co',
          email: 'orig@prospect.test',
          phone: '+1 555 0101',
          source: 'website',
        })
        .expect(201);
      const leadId = created.body.id as string;

      // Blank fullName, invalid email, and unknown fields rejected with 400
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ fullName: '   ' })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ email: 'not-an-email' })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ status: 'qualified' })
        .expect(400);
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ organizationId: otherOrg.organizationId })
        .expect(400);

      // Edit lead and clear optional fields
      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({
          fullName: '  Corrected Prospect  ',
          companyName: null,
          email: '',
          phone: '  +1 555 0199  ',
          source: null,
        })
        .expect(200);
      expect(updated.body).toMatchObject({
        id: leadId,
        fullName: 'Corrected Prospect',
        companyName: null,
        email: null,
        phone: '+1 555 0199',
        source: null,
      });

      // Audit log captures old and new values
      const logs = await queryLeadAuditLogs(org.organizationId, org.userId, leadId);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: 'lead.updated',
        actor_user_id: org.userId,
        old_value: {
          fullName: 'Original Prospect',
          companyName: 'Old Co',
          email: 'orig@prospect.test',
          phone: '+1 555 0101',
          source: 'website',
        },
        new_value: {
          fullName: 'Corrected Prospect',
          companyName: null,
          email: null,
          phone: '+1 555 0199',
          source: null,
        },
      });

      // Foreign org cannot edit this lead -> 404
      await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${otherOrg.accessToken}`)
        .send({ fullName: 'Hijacked' })
        .expect(404);

      // Convert lead, then editing it returns 409 Conflict
      await request(app.getHttpServer())
        .post(`/api/v1/crm/leads/${leadId}/convert`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${leadId}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ fullName: 'Post Conversion Edit' })
        .expect(409);

      // Create another lead, suspend org, and verify 403 ORGANIZATION_SUSPENDED
      const openLead = await request(app.getHttpServer())
        .post('/api/v1/crm/leads')
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ fullName: 'Before Suspend' })
        .expect(201);

      const platformDb = app.get(PlatformDataSourceService);
      await platformDb.query(
        `INSERT INTO organization_status (organization_id, status, reason, changed_at)
         VALUES ($1, 'suspended', 'Part C suspension check', now())
         ON CONFLICT (organization_id)
         DO UPDATE SET status = 'suspended', reason = EXCLUDED.reason, changed_at = now()`,
        [org.organizationId],
      );
      const suspEdit = await request(app.getHttpServer())
        .patch(`/api/v1/crm/leads/${openLead.body.id}`)
        .set('Authorization', `Bearer ${org.accessToken}`)
        .send({ fullName: 'Blocked Edit' })
        .expect(403);
      expect(suspEdit.body.code).toBe('ORGANIZATION_SUSPENDED');
    });
  });

  describe('concurrent lead conversion & edit locking (REVIEW-012 G1)', () => {
    it('serializes two simultaneous conversions across 20 rounds: always one 201, one 409, and exactly one customer', async () => {
      const org = await createOrganizationWithOwner(app, {
        organizationName: 'G1 Double Convert Co',
      });

      for (let i = 0; i < 20; i++) {
        const created = await request(app.getHttpServer())
          .post('/api/v1/crm/leads')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            fullName: `Race Lead ${i}`,
            companyName: `Race Co ${i}`,
            email: `race-${i}@example.test`,
          })
          .expect(201);
        const leadId = created.body.id as string;

        const [resA, resB] = await Promise.all([
          request(app.getHttpServer())
            .post(`/api/v1/crm/leads/${leadId}/convert`)
            .set('Authorization', `Bearer ${org.accessToken}`),
          request(app.getHttpServer())
            .post(`/api/v1/crm/leads/${leadId}/convert`)
            .set('Authorization', `Bearer ${org.accessToken}`),
        ]);

        const statuses = [resA.status, resB.status].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 409]);

        const winner = resA.status === 201 ? resA.body : resB.body;
        const customersRes = await request(app.getHttpServer())
          .get('/api/v1/crm/customers')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .expect(200);
        const matchingCustomers = (customersRes.body as Array<{ id: string; convertedFromLeadId: string | null }>).filter(
          (c) => c.convertedFromLeadId === leadId,
        );
        expect(matchingCustomers).toHaveLength(1);
        expect(matchingCustomers[0].id).toBe(winner.id);
      }
    });

    it('serializes simultaneous conversion and edit across 20 rounds: never a 200 edit missing from the created customer', async () => {
      const org = await createOrganizationWithOwner(app, {
        organizationName: 'G1 Convert vs Edit Co',
      });

      for (let i = 0; i < 20; i++) {
        const oldCompany = `Old Co ${i}`;
        const oldEmail = `old-${i}@example.test`;
        const newCompany = `New Co ${i}`;
        const newEmail = `new-${i}@example.test`;

        const created = await request(app.getHttpServer())
          .post('/api/v1/crm/leads')
          .set('Authorization', `Bearer ${org.accessToken}`)
          .send({
            fullName: `Prospect ${i}`,
            companyName: oldCompany,
            email: oldEmail,
            phone: '+1 555 0100',
          })
          .expect(201);
        const leadId = created.body.id as string;

        const [convertRes, editRes] = await Promise.all([
          request(app.getHttpServer())
            .post(`/api/v1/crm/leads/${leadId}/convert`)
            .set('Authorization', `Bearer ${org.accessToken}`),
          request(app.getHttpServer())
            .patch(`/api/v1/crm/leads/${leadId}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .send({
              fullName: `Updated Prospect ${i}`,
              companyName: newCompany,
              email: newEmail,
              phone: '+1 555 0200',
            }),
        ]);

        expect(convertRes.status).toBe(201);
        expect([200, 409]).toContain(editRes.status);

        const customer = (
          await request(app.getHttpServer())
            .get(`/api/v1/crm/customers/${convertRes.body.id}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .expect(200)
        ).body as { name: string; email: string | null; phone: string | null };

        const lead = (
          await request(app.getHttpServer())
            .get(`/api/v1/crm/leads/${leadId}`)
            .set('Authorization', `Bearer ${org.accessToken}`)
            .expect(200)
        ).body as {
          status: string;
          companyName: string | null;
          email: string | null;
          phone: string | null;
        };

        expect(lead.status).toBe('converted');

        if (editRes.status === 200) {
          // Edit won the lock before conversion: customer MUST have the edited details
          expect(customer.name).toBe(newCompany);
          expect(customer.email).toBe(newEmail);
          expect(customer.phone).toBe('+1 555 0200');
          expect(lead.companyName).toBe(newCompany);
          expect(lead.email).toBe(newEmail);
        } else {
          // Conversion won the lock first: edit got 409 and both lead & customer kept the old details
          expect(customer.name).toBe(oldCompany);
          expect(customer.email).toBe(oldEmail);
          expect(customer.phone).toBe('+1 555 0100');
          expect(lead.companyName).toBe(oldCompany);
          expect(lead.email).toBe(oldEmail);
        }
      }
    });
  });
});
