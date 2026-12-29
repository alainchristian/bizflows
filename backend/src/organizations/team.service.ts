import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { MembershipRole } from '../common/memberships/membership-role.enum.js';
import { MembershipsService } from '../common/memberships/memberships.service.js';
import { assertOrganizationNotSuspended } from '../common/organization-status.js';
import {
  assertOrganizationSubscriptionActive,
  createPlanLimitReachedException,
  getEffectivePlanLimits,
} from '../common/subscription-state.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { UsersService } from '../users/users.service.js';
import { InvitationStatus } from './invitations/invitation-status.enum.js';
import { InvitationsService } from './invitations/invitations.service.js';

export interface TeamMember {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: MembershipRole;
}

@Injectable()
export class TeamService {
  constructor(
    private readonly membershipsService: MembershipsService,
    private readonly usersService: UsersService,
    private readonly invitationsService: InvitationsService,
    private readonly auditService: AuditService,
    private readonly tenantContext: TenantContextStore,
  ) {}

  async listMembers(organizationId: string): Promise<TeamMember[]> {
    const memberships = await this.membershipsService.listForOrganization(organizationId);
    const users = await this.usersService.findByIds(memberships.map((m) => m.userId));

    return memberships.map((membership) => {
      const user = users.find((u) => u.id === membership.userId);
      return {
        membershipId: membership.id,
        userId: membership.userId,
        email: user?.email ?? '(unknown)',
        fullName: user?.fullName ?? '(unknown)',
        role: membership.role,
      };
    });
  }

  async inviteMember(
    organizationId: string,
    invitedByUserId: string,
    email: string,
    role: MembershipRole,
  ) {
    const normalizedEmail = email.trim().toLowerCase();

    // Serialize invitations & acceptances per organization so user limits hold under concurrency.
    await this.membershipsService.lockOrganization(organizationId);

    if (role === MembershipRole.OWNER) {
      await this.assertActorIsOwner(
        organizationId,
        invitedByUserId,
        'Only an owner can invite another owner',
      );
    }

    const existingUser = await this.usersService.findByEmail(normalizedEmail);
    if (existingUser) {
      const existingMembership = await this.membershipsService.findMembership(
        existingUser.id,
        organizationId,
      );
      if (existingMembership) {
        throw new ConflictException('This person is already a member of the organization');
      }
    }

    const { limits } = await getEffectivePlanLimits(
      this.tenantContext.manager,
      organizationId,
    );
    if (limits && limits.maxUsers !== null) {
      const membersCount = (await this.membershipsService.listForOrganization(organizationId))
        .length;
      const pendingCount = (
        await this.invitationsService.listPendingForCurrentOrganization()
      ).length;
      const currentUsers = membersCount + pendingCount;
      if (currentUsers >= limits.maxUsers) {
        throw createPlanLimitReachedException('users', limits.maxUsers, currentUsers);
      }
    }

    const invitation = await this.invitationsService.createInvitation(
      normalizedEmail,
      role,
      invitedByUserId,
    );

    await this.auditService.record({
      actorUserId: invitedByUserId,
      action: 'invitation.created',
      entityType: 'invitation',
      entityId: invitation.id,
      oldValue: null,
      newValue: { email: invitation.email, role: invitation.role, status: invitation.status },
    });

    return invitation;
  }

  listPendingInvitations() {
    return this.invitationsService.listPendingForCurrentOrganization();
  }

  async revokeInvitation(organizationId: string, actorUserId: string, id: string) {
    const pending = await this.invitationsService.findPendingById(id);
    if (!pending) {
      throw new NotFoundException('Invitation not found');
    }

    if (pending.role === MembershipRole.OWNER) {
      await this.assertActorIsOwner(
        organizationId,
        actorUserId,
        'Only an owner can revoke an owner invitation',
      );
    }

    const revoked = await this.invitationsService.revoke(id);
    if (!revoked) {
      throw new NotFoundException('Invitation not found');
    }

    await this.auditService.record({
      actorUserId,
      action: 'invitation.revoked',
      entityType: 'invitation',
      entityId: revoked.id,
      oldValue: { status: InvitationStatus.PENDING },
      newValue: { status: revoked.status, email: revoked.email, role: revoked.role },
    });

    return revoked;
  }

  async acceptInvitation(userId: string, userEmail: string, invitationId: string) {
    const invitation = await this.invitationsService.findPendingByIdForEmail(
      invitationId,
      userEmail.trim().toLowerCase(),
    );
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    if (invitation.expiresAt < new Date()) {
      throw new BadRequestException('This invitation has expired');
    }

    // Establish organization context for this transaction so RLS permits
    // verifying the inviter's current role and recording the audit log.
    // Acquire the per-org advisory lock before reading memberships so a
    // concurrent demotion of the inviter serializes cleanly.
    await this.tenantContext.setOrganizationId(invitation.organizationId);
    await assertOrganizationNotSuspended(
      this.tenantContext.manager,
      invitation.organizationId,
    );
    await assertOrganizationSubscriptionActive(
      this.tenantContext.manager,
      invitation.organizationId,
    );
    await this.membershipsService.lockOrganization(invitation.organizationId);

    const { limits } = await getEffectivePlanLimits(
      this.tenantContext.manager,
      invitation.organizationId,
    );
    if (limits && limits.maxUsers !== null) {
      const membersCount = (
        await this.membershipsService.listForOrganization(invitation.organizationId)
      ).length;
      if (membersCount >= limits.maxUsers) {
        throw createPlanLimitReachedException(
          'users',
          limits.maxUsers,
          membersCount,
          `This business has reached its user limit (${limits.maxUsers}). Ask its owner to upgrade the plan.`,
        );
      }
    }

    if (invitation.role === MembershipRole.OWNER) {
      const inviterMembership = await this.membershipsService.findMembership(
        invitation.invitedByUserId,
        invitation.organizationId,
      );
      if (!inviterMembership || inviterMembership.role !== MembershipRole.OWNER) {
        throw new ForbiddenException('Only an owner can grant the owner role');
      }
    }

    const existingMembership = await this.membershipsService.findMembership(
      userId,
      invitation.organizationId,
    );
    const membership =
      existingMembership ??
      (await this.membershipsService.createMembership(
        userId,
        invitation.organizationId,
        invitation.role,
      ));

    await this.invitationsService.markAccepted(invitation);

    await this.auditService.record({
      actorUserId: userId,
      action: 'invitation.accepted',
      entityType: 'invitation',
      entityId: invitation.id,
      oldValue: { status: InvitationStatus.PENDING },
      newValue: {
        status: InvitationStatus.ACCEPTED,
        membershipId: membership.id,
        userId,
        role: membership.role,
      },
    });

    return membership;
  }

  async updateMemberRole(
    organizationId: string,
    actorUserId: string,
    membershipId: string,
    role: MembershipRole,
  ) {
    await this.membershipsService.lockOrganization(organizationId);

    const membership = await this.membershipsService.findInOrganization(
      organizationId,
      membershipId,
    );
    if (!membership) {
      throw new NotFoundException('Member not found');
    }

    if (role === MembershipRole.OWNER) {
      await this.assertActorIsOwner(
        organizationId,
        actorUserId,
        'Only an owner can grant the owner role',
      );
    }

    if (membership.role === MembershipRole.OWNER) {
      await this.assertActorIsOwner(
        organizationId,
        actorUserId,
        'Only an owner can modify an owner role',
      );
    }

    if (membership.role === MembershipRole.OWNER && role !== MembershipRole.OWNER) {
      await this.assertNotLastOwner(organizationId);
    }

    const previousRole = membership.role;
    const updated = await this.membershipsService.updateRole(membership, role);

    await this.auditService.record({
      actorUserId,
      action: 'membership.role_changed',
      entityType: 'membership',
      entityId: updated.id,
      oldValue: { role: previousRole, userId: updated.userId },
      newValue: { role: updated.role, userId: updated.userId },
    });

    return updated;
  }

  async removeMember(
    organizationId: string,
    actorUserId: string,
    membershipId: string,
  ): Promise<void> {
    await this.membershipsService.lockOrganization(organizationId);

    const membership = await this.membershipsService.findInOrganization(
      organizationId,
      membershipId,
    );
    if (!membership) {
      throw new NotFoundException('Member not found');
    }

    if (membership.role === MembershipRole.OWNER) {
      await this.assertActorIsOwner(
        organizationId,
        actorUserId,
        'Only an owner can remove an owner',
      );
      await this.assertNotLastOwner(organizationId);
    }

    const removedId = membership.id;
    const removedRole = membership.role;
    const removedUserId = membership.userId;

    await this.membershipsService.remove(membership);

    await this.auditService.record({
      actorUserId,
      action: 'membership.removed',
      entityType: 'membership',
      entityId: removedId,
      oldValue: { role: removedRole, userId: removedUserId },
      newValue: null,
    });
  }

  private async assertActorIsOwner(
    organizationId: string,
    actorUserId: string,
    message: string,
  ): Promise<void> {
    const actorMembership = await this.membershipsService.findMembership(
      actorUserId,
      organizationId,
    );
    if (!actorMembership || actorMembership.role !== MembershipRole.OWNER) {
      throw new ForbiddenException(message);
    }
  }

  private async assertNotLastOwner(organizationId: string): Promise<void> {
    const ownerCount = await this.membershipsService.countOwners(organizationId);
    if (ownerCount <= 1) {
      throw new BadRequestException(
        'An organization must always have at least one owner',
      );
    }
  }
}
