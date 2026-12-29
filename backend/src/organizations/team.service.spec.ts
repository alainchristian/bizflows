import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { MembershipRole } from '../common/memberships/membership-role.enum.js';
import { MembershipsService } from '../common/memberships/memberships.service.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { UsersService } from '../users/users.service.js';
import { InvitationStatus } from './invitations/invitation-status.enum.js';
import { InvitationsService } from './invitations/invitations.service.js';
import { TeamService } from './team.service.js';

describe('TeamService', () => {
  let membershipsService: {
    lockOrganization: ReturnType<typeof vi.fn>;
    findMembership: ReturnType<typeof vi.fn>;
    findInOrganization: ReturnType<typeof vi.fn>;
    countOwners: ReturnType<typeof vi.fn>;
    createMembership: ReturnType<typeof vi.fn>;
    updateRole: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    listForOrganization: ReturnType<typeof vi.fn>;
  };
  let usersService: {
    findByEmail: ReturnType<typeof vi.fn>;
    findByIds: ReturnType<typeof vi.fn>;
  };
  let invitationsService: {
    createInvitation: ReturnType<typeof vi.fn>;
    listPendingForCurrentOrganization: ReturnType<typeof vi.fn>;
    findPendingById: ReturnType<typeof vi.fn>;
    revoke: ReturnType<typeof vi.fn>;
    findPendingByIdForEmail: ReturnType<typeof vi.fn>;
    markAccepted: ReturnType<typeof vi.fn>;
  };
  let auditService: {
    record: ReturnType<typeof vi.fn>;
  };
  let tenantContext: {
    setOrganizationId: ReturnType<typeof vi.fn>;
    manager: { query: ReturnType<typeof vi.fn> };
  };
  let service: TeamService;

  beforeEach(() => {
    membershipsService = {
      lockOrganization: vi.fn().mockResolvedValue(undefined),
      findMembership: vi.fn(),
      findInOrganization: vi.fn(),
      countOwners: vi.fn(),
      createMembership: vi.fn(),
      updateRole: vi.fn((m, role) => {
        m.role = role;
        return Promise.resolve(m);
      }),
      remove: vi.fn().mockResolvedValue(undefined),
      listForOrganization: vi.fn(),
    };
    usersService = {
      findByEmail: vi.fn().mockResolvedValue(null),
      findByIds: vi.fn(),
    };
    invitationsService = {
      createInvitation: vi.fn(),
      listPendingForCurrentOrganization: vi.fn(),
      findPendingById: vi.fn(),
      revoke: vi.fn(),
      findPendingByIdForEmail: vi.fn(),
      markAccepted: vi.fn().mockResolvedValue(undefined),
    };
    auditService = {
      record: vi.fn().mockResolvedValue(undefined),
    };
    tenantContext = {
      setOrganizationId: vi.fn().mockResolvedValue(undefined),
      manager: {
        query: vi.fn().mockImplementation(async (sql: string) => {
          if (sql.includes('FROM subscriptions')) {
            return [
              {
                plan_code: 'free',
                trial_ends_at: new Date(Date.now() + 30 * 86400_000),
                paid_until: null,
                free_chosen_at: null,
                db_now: new Date(),
              },
            ];
          }
          return [];
        }),
      },
    };

    service = new TeamService(
      membershipsService as unknown as MembershipsService,
      usersService as unknown as UsersService,
      invitationsService as unknown as InvitationsService,
      auditService as unknown as AuditService,
      tenantContext as unknown as TenantContextStore,
    );
  });

  describe('owner protection (service layer)', () => {
    it('forbids a non-owner from inviting an owner', async () => {
      membershipsService.findMembership.mockResolvedValue({
        id: 'm-admin',
        userId: 'admin-1',
        organizationId: 'org-1',
        role: MembershipRole.ADMIN,
      });

      await expect(
        service.inviteMember('org-1', 'admin-1', 'new@example.com', MembershipRole.OWNER),
      ).rejects.toThrow(ForbiddenException);
      expect(invitationsService.createInvitation).not.toHaveBeenCalled();
    });

    it('forbids a non-owner from granting the owner role', async () => {
      membershipsService.findInOrganization.mockResolvedValue({
        id: 'm-member',
        userId: 'member-1',
        organizationId: 'org-1',
        role: MembershipRole.MEMBER,
      });
      membershipsService.findMembership.mockResolvedValue({
        id: 'm-admin',
        userId: 'admin-1',
        organizationId: 'org-1',
        role: MembershipRole.ADMIN,
      });

      await expect(
        service.updateMemberRole('org-1', 'admin-1', 'm-member', MembershipRole.OWNER),
      ).rejects.toThrow(ForbiddenException);
      expect(membershipsService.updateRole).not.toHaveBeenCalled();
    });

    it('forbids a non-owner from demoting an owner', async () => {
      membershipsService.findInOrganization.mockResolvedValue({
        id: 'm-owner',
        userId: 'owner-1',
        organizationId: 'org-1',
        role: MembershipRole.OWNER,
      });
      membershipsService.findMembership.mockResolvedValue({
        id: 'm-admin',
        userId: 'admin-1',
        organizationId: 'org-1',
        role: MembershipRole.ADMIN,
      });

      await expect(
        service.updateMemberRole('org-1', 'admin-1', 'm-owner', MembershipRole.ADMIN),
      ).rejects.toThrow(ForbiddenException);
      expect(membershipsService.updateRole).not.toHaveBeenCalled();
    });

    it('forbids a non-owner from removing an owner', async () => {
      membershipsService.findInOrganization.mockResolvedValue({
        id: 'm-owner',
        userId: 'owner-1',
        organizationId: 'org-1',
        role: MembershipRole.OWNER,
      });
      membershipsService.findMembership.mockResolvedValue({
        id: 'm-admin',
        userId: 'admin-1',
        organizationId: 'org-1',
        role: MembershipRole.ADMIN,
      });

      await expect(service.removeMember('org-1', 'admin-1', 'm-owner')).rejects.toThrow(
        ForbiddenException,
      );
      expect(membershipsService.remove).not.toHaveBeenCalled();
    });

    it('keeps last-owner protection when an owner tries to demote or remove the sole owner', async () => {
      const ownerMembership = {
        id: 'm-owner',
        userId: 'owner-1',
        organizationId: 'org-1',
        role: MembershipRole.OWNER,
      };
      membershipsService.findInOrganization.mockResolvedValue(ownerMembership);
      membershipsService.findMembership.mockResolvedValue(ownerMembership);
      membershipsService.countOwners.mockResolvedValue(1);

      await expect(
        service.updateMemberRole('org-1', 'owner-1', 'm-owner', MembershipRole.ADMIN),
      ).rejects.toThrow(BadRequestException);
      await expect(service.removeMember('org-1', 'owner-1', 'm-owner')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('refuses acceptance of a pending owner invitation created by a non-owner', async () => {
      invitationsService.findPendingByIdForEmail.mockResolvedValue({
        id: 'inv-1',
        organizationId: 'org-1',
        email: 'target@example.com',
        role: MembershipRole.OWNER,
        invitedByUserId: 'admin-1',
        status: InvitationStatus.PENDING,
        expiresAt: new Date(Date.now() + 60_000),
      });
      membershipsService.findMembership.mockResolvedValue({
        id: 'm-admin',
        userId: 'admin-1',
        organizationId: 'org-1',
        role: MembershipRole.ADMIN,
      });

      await expect(
        service.acceptInvitation('target-1', 'target@example.com', 'inv-1'),
      ).rejects.toThrow(ForbiddenException);
      expect(tenantContext.setOrganizationId).toHaveBeenCalledWith('org-1');
      expect(membershipsService.lockOrganization).toHaveBeenCalledWith('org-1');
      expect(membershipsService.createMembership).not.toHaveBeenCalled();
      expect(auditService.record).not.toHaveBeenCalled();
    });

    it('forbids a non-owner from revoking an owner invitation (R3)', async () => {
      invitationsService.findPendingById.mockResolvedValue({
        id: 'inv-owner',
        organizationId: 'org-1',
        email: 'owner2@example.com',
        role: MembershipRole.OWNER,
        status: InvitationStatus.PENDING,
      });
      membershipsService.findMembership.mockResolvedValue({
        id: 'm-admin',
        userId: 'admin-1',
        organizationId: 'org-1',
        role: MembershipRole.ADMIN,
      });

      await expect(service.revokeInvitation('org-1', 'admin-1', 'inv-owner')).rejects.toThrow(
        ForbiddenException,
      );
      expect(invitationsService.revoke).not.toHaveBeenCalled();
      expect(auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('audit logging', () => {
    it('records an audit entry on role change with previous and new roles', async () => {
      membershipsService.findInOrganization.mockResolvedValue({
        id: 'm-1',
        userId: 'u-1',
        organizationId: 'org-1',
        role: MembershipRole.MEMBER,
      });

      await service.updateMemberRole('org-1', 'owner-1', 'm-1', MembershipRole.ADMIN);

      expect(auditService.record).toHaveBeenCalledWith({
        actorUserId: 'owner-1',
        action: 'membership.role_changed',
        entityType: 'membership',
        entityId: 'm-1',
        oldValue: { role: MembershipRole.MEMBER, userId: 'u-1' },
        newValue: { role: MembershipRole.ADMIN, userId: 'u-1' },
      });
    });
  });
});
