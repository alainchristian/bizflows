import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { backdateColumn } from './utils/backdate-for-testing.js';
import { expectTenantIsolation } from './utils/expect-tenant-isolation.js';
import { queryAuditLogs } from './utils/query-audit-logs.js';
import {
  createOrganizationWithOwner,
  inviteAndAcceptMember,
  TenantFixture,
} from './utils/tenant-fixtures.js';

describe('Team & RBAC (e2e)', () => {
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
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Invite -> accept', () => {
    it('lets an owner invite someone, who then appears as a real member on acceptance', async () => {
      const owner = await createOrganizationWithOwner(app);
      const teammate = await inviteAndAcceptMember(app, owner, 'member');

      const response = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/members')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      const roster = response.body as Array<{ userId: string; role: string }>;
      expect(roster).toContainEqual(
        expect.objectContaining({ userId: teammate.userId, role: 'member' }),
      );
      expect(roster).toHaveLength(2); // owner + teammate
    });

    it('rejects acceptance by a user whose email does not match the invitation', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email: 'invited-person@example.com', role: 'member' })
        .expect(201);

      const intruder = await createOrganizationWithOwner(app); // an unrelated, already-registered user

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${invite.body.id}/accept`)
        .set('Authorization', `Bearer ${intruder.accessToken}`)
        .expect(404);
    });

    it('lets an owner revoke a pending invitation', async () => {
      const owner = await createOrganizationWithOwner(app);
      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email: 'revoke-me@example.com', role: 'member' })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/invitations/${invite.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${invite.body.id}/accept`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(404);
    });

    it('refuses to accept an expired invitation', async () => {
      const owner = await createOrganizationWithOwner(app);
      const inviteeEmail = `expired-invite-${randomUUID()}@example.com`;
      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email: inviteeEmail, role: 'member' })
        .expect(201);

      await backdateColumn(app, {
        table: 'invitations',
        column: 'expires_at',
        id: invite.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
        value: new Date(Date.now() - 24 * 60 * 60 * 1000), // 1 day in the past
      });

      const { accessToken } = await createOrganizationWithOwner(app, { email: inviteeEmail });

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${invite.body.id}/accept`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(400);
    });
  });

  describe('Permission enforcement', () => {
    it('denies a Member-role user the Owner-only role-management action (the required Step 4 check)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');

      // Member is denied -- @RequirePermission(MEMBERS_MANAGE_ROLES) grants
      // only the owner role (see role-permissions.ts).
      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${member.membershipId}/role`)
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({ role: 'admin' })
        .expect(403);

      // The owner performing the exact same action succeeds -- proving the
      // 403 above is the permission check working, not e.g. a broken route.
      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${member.membershipId}/role`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ role: 'admin' })
        .expect(200);
    });

    it('denies a Member-role user from inviting, but allows an Admin', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');
      const admin = await inviteAndAcceptMember(app, owner, 'admin');

      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${member.accessToken}`)
        .send({ email: 'someone@example.com', role: 'member' })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ email: 'someone-else@example.com', role: 'member' })
        .expect(201);
    });

    it('refuses to demote or remove the last owner', async () => {
      const owner = await createOrganizationWithOwner(app);
      const ownerMembership = (
        await request(app.getHttpServer())
          .get('/api/v1/organizations/current/members')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .expect(200)
      ).body[0];

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${ownerMembership.membershipId}/role`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ role: 'admin' })
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/members/${ownerMembership.membershipId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(400);
    });
  });

  describe('Owner protection (T1)', () => {
    it('forbids an Admin from inviting an Owner, while an Owner succeeds', async () => {
      const owner = await createOrganizationWithOwner(app);
      const admin = await inviteAndAcceptMember(app, owner, 'admin');

      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ email: `admin-owner-invite-${randomUUID()}@example.com`, role: 'owner' })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email: `owner-owner-invite-${randomUUID()}@example.com`, role: 'owner' })
        .expect(201);
    });

    it('forbids an Admin from granting the Owner role, while an Owner succeeds', async () => {
      const owner = await createOrganizationWithOwner(app);
      const admin = await inviteAndAcceptMember(app, owner, 'admin');
      const member = await inviteAndAcceptMember(app, owner, 'member');

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${member.membershipId}/role`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ role: 'owner' })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${member.membershipId}/role`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ role: 'owner' })
        .expect(200);
    });

    it('forbids an Admin from demoting an Owner, while an Owner succeeds when another owner exists', async () => {
      const owner1 = await createOrganizationWithOwner(app);
      const owner2 = await inviteAndAcceptMember(app, owner1, 'owner');
      const admin = await inviteAndAcceptMember(app, owner1, 'admin');

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${owner2.membershipId}/role`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({ role: 'admin' })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${owner2.membershipId}/role`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .send({ role: 'admin' })
        .expect(200);
    });

    it('forbids an Admin from removing an Owner, while an Owner succeeds when another owner exists', async () => {
      const owner1 = await createOrganizationWithOwner(app);
      const owner2 = await inviteAndAcceptMember(app, owner1, 'owner');
      const admin = await inviteAndAcceptMember(app, owner1, 'admin');

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/members/${owner2.membershipId}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/members/${owner2.membershipId}`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .expect(200);
    });

    it('refuses acceptance of a pending owner invitation whose inviter is no longer an owner', async () => {
      const owner1 = await createOrganizationWithOwner(app);
      const owner2 = await inviteAndAcceptMember(app, owner1, 'owner');
      const targetEmail = `demoted-inviter-${randomUUID()}@example.com`;

      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner2.accessToken}`)
        .send({ email: targetEmail, role: 'owner' })
        .expect(201);

      // Owner 1 demotes Owner 2 to admin before the target accepts
      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${owner2.membershipId}/role`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .send({ role: 'admin' })
        .expect(200);

      const targetUser = await createOrganizationWithOwner(app, { email: targetEmail });

      await request(app.getHttpServer())
        .post(`/api/v1/invitations/${invite.body.id}/accept`)
        .set('Authorization', `Bearer ${targetUser.accessToken}`)
        .expect(403);
    });

    it('forbids an Admin from revoking an Owner invitation, while an Owner succeeds (R3)', async () => {
      const owner = await createOrganizationWithOwner(app);
      const admin = await inviteAndAcceptMember(app, owner, 'admin');

      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email: `owner-revoke-check-${randomUUID()}@example.com`, role: 'owner' })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/invitations/${invite.body.id}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/invitations/${invite.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
    });
  });

  describe('Concurrent last-owner protection (R1)', () => {
    async function getOwnerMembershipId(owner: TenantFixture): Promise<string> {
      const res = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/members')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);
      const members = res.body as Array<{ membershipId: string; userId: string; role: string }>;
      const found = members.find((m) => m.userId === owner.userId);
      if (!found) {
        throw new Error('Expected owner membership in roster');
      }
      return found.membershipId;
    }

    it('keeps at least one Owner when two Owners remove each other concurrently (repeated)', async () => {
      for (let i = 0; i < 5; i++) {
        const owner1 = await createOrganizationWithOwner(app);
        const owner1MembershipId = await getOwnerMembershipId(owner1);
        const owner2 = await inviteAndAcceptMember(app, owner1, 'owner');

        const [res1, res2] = await Promise.all([
          request(app.getHttpServer())
            .delete(`/api/v1/organizations/current/members/${owner2.membershipId}`)
            .set('Authorization', `Bearer ${owner1.accessToken}`),
          request(app.getHttpServer())
            .delete(`/api/v1/organizations/current/members/${owner1MembershipId}`)
            .set('Authorization', `Bearer ${owner2.accessToken}`),
        ]);

        // Exactly one succeeds (200); the other must be rejected (400 last-owner or 403 actor removed)
        const statuses = [res1.status, res2.status].sort((a, b) => a - b);
        expect(statuses[0]).toBe(200);
        expect(statuses[1]).toBeGreaterThanOrEqual(400);

        const survivorToken = res1.status === 200 ? owner1.accessToken : owner2.accessToken;
        const roster = (
          await request(app.getHttpServer())
            .get('/api/v1/organizations/current/members')
            .set('Authorization', `Bearer ${survivorToken}`)
            .expect(200)
        ).body as Array<{ role: string }>;
        expect(roster.filter((m) => m.role === 'owner').length).toBeGreaterThanOrEqual(1);
      }
    });

    it('keeps at least one Owner when two Owners demote each other concurrently (repeated)', async () => {
      for (let i = 0; i < 5; i++) {
        const owner1 = await createOrganizationWithOwner(app);
        const owner1MembershipId = await getOwnerMembershipId(owner1);
        const owner2 = await inviteAndAcceptMember(app, owner1, 'owner');

        const [res1, res2] = await Promise.all([
          request(app.getHttpServer())
            .patch(`/api/v1/organizations/current/members/${owner2.membershipId}/role`)
            .set('Authorization', `Bearer ${owner1.accessToken}`)
            .send({ role: 'admin' }),
          request(app.getHttpServer())
            .patch(`/api/v1/organizations/current/members/${owner1MembershipId}/role`)
            .set('Authorization', `Bearer ${owner2.accessToken}`)
            .send({ role: 'admin' }),
        ]);

        const statuses = [res1.status, res2.status].sort((a, b) => a - b);
        expect(statuses[0]).toBe(200);
        expect(statuses[1]).toBeGreaterThanOrEqual(400);

        const roster = (
          await request(app.getHttpServer())
            .get('/api/v1/organizations/current/members')
            .set('Authorization', `Bearer ${owner1.accessToken}`)
            .expect(200)
        ).body as Array<{ role: string }>;
        expect(roster.filter((m) => m.role === 'owner').length).toBeGreaterThanOrEqual(1);
      }
    });

    it('keeps at least one Owner when one Owner removes the other while demoting themselves concurrently (repeated)', async () => {
      for (let i = 0; i < 5; i++) {
        const owner1 = await createOrganizationWithOwner(app);
        const owner1MembershipId = await getOwnerMembershipId(owner1);
        const owner2 = await inviteAndAcceptMember(app, owner1, 'owner');

        const [removeRes, demoteRes] = await Promise.all([
          request(app.getHttpServer())
            .delete(`/api/v1/organizations/current/members/${owner2.membershipId}`)
            .set('Authorization', `Bearer ${owner1.accessToken}`),
          request(app.getHttpServer())
            .patch(`/api/v1/organizations/current/members/${owner1MembershipId}/role`)
            .set('Authorization', `Bearer ${owner1.accessToken}`)
            .send({ role: 'admin' }),
        ]);

        const statuses = [removeRes.status, demoteRes.status].sort((a, b) => a - b);
        expect(statuses[0]).toBe(200);
        expect(statuses[1]).toBeGreaterThanOrEqual(400);

        const roster = (
          await request(app.getHttpServer())
            .get('/api/v1/organizations/current/members')
            .set('Authorization', `Bearer ${owner1.accessToken}`)
            .expect(200)
        ).body as Array<{ role: string }>;
        expect(roster.filter((m) => m.role === 'owner').length).toBeGreaterThanOrEqual(1);
      }
    });
  });

  describe('Team audit logging (T2)', () => {
    it('writes an audit_logs entry on invite', async () => {
      const owner = await createOrganizationWithOwner(app);
      const email = `audit-invite-${randomUUID()}@example.com`;
      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email, role: 'member' })
        .expect(201);

      const logs = await queryAuditLogs(app, {
        entityId: invite.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });

      expect(logs).toContainEqual(
        expect.objectContaining({
          action: 'invitation.created',
          old_value: null,
          new_value: expect.objectContaining({ email, role: 'member', status: 'pending' }),
        }),
      );
    });

    it('writes an audit_logs entry on revoke', async () => {
      const owner = await createOrganizationWithOwner(app);
      const email = `audit-revoke-${randomUUID()}@example.com`;
      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email, role: 'member' })
        .expect(201);

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/invitations/${invite.body.id}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      const logs = await queryAuditLogs(app, {
        entityId: invite.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });

      expect(logs).toContainEqual(
        expect.objectContaining({
          action: 'invitation.revoked',
          old_value: { status: 'pending' },
          new_value: expect.objectContaining({ status: 'revoked', email }),
        }),
      );
    });

    it('writes an audit_logs entry on accept', async () => {
      const owner = await createOrganizationWithOwner(app);
      const email = `audit-accept-${randomUUID()}@example.com`;
      const invite = await request(app.getHttpServer())
        .post('/api/v1/organizations/current/invitations')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ email, role: 'member' })
        .expect(201);

      const invitee = await createOrganizationWithOwner(app, { email });
      const accepted = await request(app.getHttpServer())
        .post(`/api/v1/invitations/${invite.body.id}/accept`)
        .set('Authorization', `Bearer ${invitee.accessToken}`)
        .expect(201);

      const logs = await queryAuditLogs(app, {
        entityId: invite.body.id,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });

      expect(logs).toContainEqual(
        expect.objectContaining({
          action: 'invitation.accepted',
          old_value: { status: 'pending' },
          new_value: expect.objectContaining({
            status: 'accepted',
            membershipId: accepted.body.id,
            userId: invitee.userId,
            role: 'member',
          }),
        }),
      );
    });

    it('writes an audit_logs entry on role change', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');

      await request(app.getHttpServer())
        .patch(`/api/v1/organizations/current/members/${member.membershipId}/role`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ role: 'admin' })
        .expect(200);

      const logs = await queryAuditLogs(app, {
        entityId: member.membershipId,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });

      expect(logs).toContainEqual(
        expect.objectContaining({
          action: 'membership.role_changed',
          old_value: { role: 'member', userId: member.userId },
          new_value: { role: 'admin', userId: member.userId },
        }),
      );
    });

    it('writes an audit_logs entry on member removal', async () => {
      const owner = await createOrganizationWithOwner(app);
      const member = await inviteAndAcceptMember(app, owner, 'member');

      await request(app.getHttpServer())
        .delete(`/api/v1/organizations/current/members/${member.membershipId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .expect(200);

      const logs = await queryAuditLogs(app, {
        entityId: member.membershipId,
        organizationId: owner.organizationId,
        userId: owner.userId,
      });

      expect(logs).toContainEqual(
        expect.objectContaining({
          action: 'membership.removed',
          old_value: { role: 'member', userId: member.userId },
          new_value: null,
        }),
      );
    });
  });

  describe('Tenant isolation on team endpoints', () => {
    let orgA: TenantFixture;
    let orgB: TenantFixture;

    beforeAll(async () => {
      orgA = await createOrganizationWithOwner(app, { organizationName: 'Team Org A' });
      orgB = await createOrganizationWithOwner(app, { organizationName: 'Team Org B' });
    });

    it("refuses org A's owner access to org B's member list", async () => {
      await expectTenantIsolation(app, {
        method: 'get',
        path: '/api/v1/organizations/current/members',
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
      });
    });

    it("refuses org A's owner from inviting into org B", async () => {
      await expectTenantIsolation(app, {
        method: 'post',
        path: '/api/v1/organizations/current/invitations',
        actingUser: orgA,
        foreignOrganizationId: orgB.organizationId,
        body: { email: 'cross-tenant@example.com', role: 'owner' },
      });
    });

    it("org isolation is checked before permission -- org A's owner still can't reach org B even though 'owner' would satisfy any permission check", async () => {
      // This is the point of running OrganizationContextGuard before
      // PermissionGuard: being an owner (of org A) is never enough on its
      // own, because the org-membership check for org B fails first.
      const response = await request(app.getHttpServer())
        .get('/api/v1/organizations/current/members')
        .set('Authorization', `Bearer ${orgA.accessToken}`)
        .set('X-Organization-Id', orgB.organizationId)
        .send();

      expect(response.status).toBe(403);
      expect(response.body.message).not.toMatch(/permission/i);
      expect(response.body.message).toMatch(/access to this organization/i);
    });
  });
});
