import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { In } from 'typeorm';
import { MembershipRole } from '../common/memberships/membership-role.enum.js';
import { MembershipsService } from '../common/memberships/memberships.service.js';
import { getOrganizationStatus } from '../common/organization-status.js';
import {
  createPlanLimitReachedException,
  getEffectivePlanLimits,
  OWNER_HAS_SUSPENDED_ORGANIZATION_CODE,
  type PlanCode,
  type SubscriptionState,
} from '../common/subscription-state.js';
import { TenantContextStore } from '../common/tenant-context/tenant-context.store.js';
import { ExpenseCategoriesService } from '../expenses/expense-categories.service.js';
import { CreateOrganizationDto } from './dto/create-organization.dto.js';
import { UpdateOrganizationSettingsDto } from './dto/update-organization-settings.dto.js';
import { Organization } from './entities/organization.entity.js';
import { OrganizationSettingsRepository } from './repositories/organization-settings.repository.js';

export interface OrganizationSummary {
  id: string;
  name: string;
  countryCode: string;
  baseCurrency: string;
  role: MembershipRole;
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly tenantContext: TenantContextStore,
    private readonly membershipsService: MembershipsService,
    private readonly organizationSettings: OrganizationSettingsRepository,
    @Optional()
    @Inject(forwardRef(() => ExpenseCategoriesService))
    private readonly expenseCategoriesService?: ExpenseCategoriesService,
  ) {}

  private get organizationsRepository() {
    return this.tenantContext.getRepository(Organization);
  }

  /**
   * Creates the organization, its default settings row, and the creating
   * user's owner membership in one go. The new organization's id is
   * generated here (rather than left to a DB default) so it can be pushed
   * into the tenant context -- and therefore `app.current_org_id` -- before
   * any of the three inserts run, satisfying their RLS policies from the
   * first statement rather than needing a bypass for creation.
   */
  async canCreateOrganization(): Promise<{ canCreate: boolean; reason: string | null }> {
    const suspendedCheck: Array<{ has_suspended: boolean }> =
      await this.tenantContext.manager.query(
        'SELECT public.user_owns_suspended_organization() AS has_suspended',
      );
    const hasSuspended = Boolean(suspendedCheck[0]?.has_suspended);
    return {
      canCreate: !hasSuspended,
      reason: hasSuspended
        ? 'You cannot create a new business while you own a suspended business.'
        : null,
    };
  }

  async createOrganization(
    userId: string,
    dto: CreateOrganizationDto,
  ): Promise<OrganizationSummary> {
    // A user who owns a suspended business cannot create another.
    const suspendedCheck: Array<{ has_suspended: boolean }> =
      await this.tenantContext.manager.query(
        'SELECT public.user_owns_suspended_organization() AS has_suspended',
      );
    if (suspendedCheck[0]?.has_suspended) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: OWNER_HAS_SUSPENDED_ORGANIZATION_CODE,
        message: 'You cannot create a new business while you own a suspended business.',
      });
    }

    const organizationId = randomUUID();
    await this.tenantContext.setOrganizationId(organizationId);

    const organization = this.organizationsRepository.create({
      id: organizationId,
      name: dto.name,
      countryCode: dto.countryCode,
      baseCurrency: dto.baseCurrency,
      timezone: dto.timezone ?? 'UTC',
      industry: dto.industry ?? null,
    });
    await this.organizationsRepository.save(organization);

    await this.organizationSettings.create({});

    await this.membershipsService.createMembership(
      userId,
      organizationId,
      MembershipRole.OWNER,
    );

    if (this.expenseCategoriesService) {
      await this.expenseCategoriesService.seedDefaultsForCurrentOrganization();
    }

    return {
      id: organization.id,
      name: organization.name,
      countryCode: organization.countryCode,
      baseCurrency: organization.baseCurrency,
      role: MembershipRole.OWNER,
    };
  }

  async listForUser(userId: string): Promise<OrganizationSummary[]> {
    const memberships = await this.membershipsService.listForUser(userId);
    if (memberships.length === 0) {
      return [];
    }

    const organizations = await this.organizationsRepository.find({
      where: { id: In(memberships.map((membership) => membership.organizationId)) },
    });

    return organizations.map((organization) => ({
      id: organization.id,
      name: organization.name,
      countryCode: organization.countryCode,
      baseCurrency: organization.baseCurrency,
      role: memberships.find((m) => m.organizationId === organization.id)!.role,
    }));
  }

  async getPublicInfo(): Promise<{ name: string; timezone: string }> {
    const organizationId = this.requireOrganizationId();
    const organization = await this.organizationsRepository.findOne({
      where: { id: organizationId },
      select: { id: true, name: true, timezone: true },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    return {
      name: organization.name,
      timezone: organization.timezone,
    };
  }

  async getCurrentOrganization() {
    const organizationId = this.requireOrganizationId();
    const organization = await this.organizationsRepository.findOne({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const settings = await this.organizationSettings.findForCurrentOrganization();
    const status = await getOrganizationStatus(
      this.tenantContext.manager,
      organizationId,
    );
    const { subscription } = await getEffectivePlanLimits(
      this.tenantContext.manager,
      organizationId,
    );
    return {
      ...organization,
      settings,
      status,
      subscription: {
        state: subscription.state,
        planCode: subscription.effectivePlanCode ?? subscription.storedPlanCode,
        daysLeft: subscription.daysLeft,
        trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
        paidUntil: subscription.paidUntil?.toISOString() ?? null,
        graceEndsAt: subscription.graceEndsAt?.toISOString() ?? null,
        inGracePeriod: subscription.inGracePeriod,
      },
    };
  }

  /**
   * Enforces the monthly UTC invoice creation limit for the current
   * organization under a per-organization advisory transaction lock so
   * parallel invoice creations cannot slip past the cap.
   */
  async assertCanCreateInvoice(): Promise<void> {
    const organizationId = this.requireOrganizationId();
    await this.tenantContext.manager.query(
      `SELECT pg_advisory_xact_lock(hashtext('org_invoice_limit:' || $1))`,
      [organizationId],
    );

    const { limits } = await getEffectivePlanLimits(
      this.tenantContext.manager,
      organizationId,
    );
    if (!limits || limits.maxInvoicesPerMonth === null) {
      return;
    }

    const countRows: Array<{ count: string | number }> =
      await this.tenantContext.manager.query(
        `SELECT COUNT(*)::int AS count
         FROM invoices
         WHERE organization_id = $1
           AND (created_at::timestamptz AT TIME ZONE 'UTC') >= date_trunc('month', now() AT TIME ZONE 'UTC')
           AND (created_at::timestamptz AT TIME ZONE 'UTC') < date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month'`,
        [organizationId],
      );
    const current = Number(countRows[0]?.count ?? 0);
    if (current >= limits.maxInvoicesPerMonth) {
      throw createPlanLimitReachedException('invoices', limits.maxInvoicesPerMonth, current);
    }
  }

  async getCurrentOrganizationBilling(userId: string): Promise<{
    planCode: PlanCode;
    planName: string;
    state: SubscriptionState;
    daysLeft: number | null;
    inGracePeriod: boolean;
    trialEndsAt: string | null;
    paidUntil: string | null;
    graceEndsAt: string | null;
    freeChosenAt: string | null;
    upcomingPlanCode: PlanCode | null;
    upcomingPlanName: string | null;
    upcomingPlanStartsAt: string | null;
    isOwner: boolean;
    organizationCurrency: string;
    limits: { maxUsers: number | null; maxInvoicesPerMonth: number | null };
    usage: {
      users: number;
      members: number;
      pendingInvitations: number;
      invoicesThisMonth: number;
    };
    plans: Array<{
      code: PlanCode;
      name: string;
      displayCurrency: string;
      displayMonthlyPrice: number | null;
      prices: Array<{ currency: string; monthlyPrice: number | null }>;
      maxUsers: number | null;
      maxInvoicesPerMonth: number | null;
    }>;
  }> {
    const organizationId = this.requireOrganizationId();
    const orgRow = await this.organizationsRepository.findOne({
      where: { id: organizationId },
    });
    const organizationCurrency = orgRow?.baseCurrency ?? 'USD';

    const { subscription, limits } = await getEffectivePlanLimits(
      this.tenantContext.manager,
      organizationId,
    );

    const membership = await this.membershipsService.findMembership(userId, organizationId);
    const isOwner = membership?.role === MembershipRole.OWNER;

    const memberCountRows: Array<{ count: string | number }> =
      await this.tenantContext.manager.query(
        `SELECT COUNT(*)::int AS count FROM memberships WHERE organization_id = $1`,
        [organizationId],
      );
    const pendingInvRows: Array<{ count: string | number }> =
      await this.tenantContext.manager.query(
        `SELECT COUNT(*)::int AS count FROM invitations WHERE organization_id = $1 AND status = 'pending' AND expires_at > now()`,
        [organizationId],
      );
    const invoiceCountRows: Array<{ count: string | number }> =
      await this.tenantContext.manager.query(
        `SELECT COUNT(*)::int AS count
         FROM invoices
         WHERE organization_id = $1
           AND (created_at::timestamptz AT TIME ZONE 'UTC') >= date_trunc('month', now() AT TIME ZONE 'UTC')
           AND (created_at::timestamptz AT TIME ZONE 'UTC') < date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month'`,
        [organizationId],
      );

    const planRows: Array<{
      code: PlanCode;
      name: string;
      max_users: number | null;
      max_invoices_per_month: number | null;
    }> = await this.tenantContext.manager.query(
      `SELECT code, name, max_users, max_invoices_per_month
       FROM plans
       ORDER BY CASE code::text WHEN 'free' THEN 0 WHEN 'starter' THEN 1 ELSE 2 END ASC`,
    );

    const priceRows: Array<{
      plan_code: PlanCode;
      currency: string;
      monthly_price: string | number | null;
    }> = await this.tenantContext.manager.query(
      `SELECT plan_code, currency, monthly_price FROM plan_prices`,
    );
    const pricesByPlan = new Map<
      PlanCode,
      Array<{ currency: string; monthlyPrice: number | null }>
    >();
    for (const row of priceRows) {
      const list = pricesByPlan.get(row.plan_code) ?? [];
      list.push({
        currency: row.currency.trim(),
        monthlyPrice: row.monthly_price === null ? null : Number(row.monthly_price),
      });
      pricesByPlan.set(row.plan_code, list);
    }

    const members = Number(memberCountRows[0]?.count ?? 0);
    const pendingInvitations = Number(pendingInvRows[0]?.count ?? 0);
    const invoicesThisMonth = Number(invoiceCountRows[0]?.count ?? 0);

    const activePlanCode = subscription.effectivePlanCode ?? subscription.storedPlanCode;
    const matchedPlan = planRows.find((p) => p.code === activePlanCode);

    const hasPrepaidDuringTrial =
      subscription.state === 'trialing' &&
      subscription.paidUntil !== null &&
      subscription.trialEndsAt !== null &&
      subscription.paidUntil.getTime() > subscription.trialEndsAt.getTime();
    const upcomingPlan = hasPrepaidDuringTrial
      ? planRows.find((p) => p.code === subscription.storedPlanCode) ?? null
      : null;

    return {
      planCode: activePlanCode,
      planName: limits?.planName ?? matchedPlan?.name ?? 'Free',
      state: subscription.state,
      daysLeft: subscription.daysLeft,
      inGracePeriod: subscription.inGracePeriod,
      trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
      paidUntil: subscription.paidUntil?.toISOString() ?? null,
      graceEndsAt: subscription.graceEndsAt?.toISOString() ?? null,
      freeChosenAt: subscription.freeChosenAt?.toISOString() ?? null,
      upcomingPlanCode: upcomingPlan?.code ?? null,
      upcomingPlanName: upcomingPlan?.name ?? null,
      upcomingPlanStartsAt: hasPrepaidDuringTrial
        ? (subscription.trialEndsAt?.toISOString() ?? null)
        : null,
      isOwner,
      organizationCurrency,
      limits: {
        maxUsers: limits?.maxUsers ?? null,
        maxInvoicesPerMonth: limits?.maxInvoicesPerMonth ?? null,
      },
      usage: {
        users: members + pendingInvitations,
        members,
        pendingInvitations,
        invoicesThisMonth,
      },
      plans: planRows.map((p) => {
        const prices = (pricesByPlan.get(p.code) ?? []).sort((a, b) => {
          if (a.currency === 'USD' && b.currency !== 'USD') return -1;
          if (b.currency === 'USD' && a.currency !== 'USD') return 1;
          return a.currency.localeCompare(b.currency);
        });
        const localPrice = prices.find(
          (pr) => pr.currency === organizationCurrency && pr.monthlyPrice !== null,
        );
        const usdPrice = prices.find((pr) => pr.currency === 'USD');
        const displayCurrency = localPrice ? localPrice.currency : 'USD';
        const displayMonthlyPrice = localPrice
          ? localPrice.monthlyPrice
          : (usdPrice?.monthlyPrice ?? null);
        return {
          code: p.code,
          name: p.name,
          displayCurrency,
          displayMonthlyPrice,
          prices,
          maxUsers: p.max_users,
          maxInvoicesPerMonth: p.max_invoices_per_month,
        };
      }),
    };
  }

  async chooseFreePlan(userId: string) {
    const organizationId = this.requireOrganizationId();
    const membership = await this.membershipsService.findMembership(userId, organizationId);
    if (!membership || membership.role !== MembershipRole.OWNER) {
      throw new ForbiddenException('Only an organization owner can switch to the Free plan');
    }

    try {
      await this.tenantContext.manager.query('SELECT public.choose_free_plan()');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('SUBSCRIPTION_NOT_EXPIRED')) {
        throw new ConflictException(
          'You can only switch to the Free plan when your trial or subscription has expired',
        );
      }
      throw err;
    }

    return this.getCurrentOrganizationBilling(userId);
  }

  /** See OrganizationSettingsRepository.reserveNextInvoiceNumber and docs/architecture/invoicing.md. */
  reserveNextInvoiceNumber(): Promise<{ number: number; prefix: string }> {
    return this.organizationSettings.reserveNextInvoiceNumber();
  }

  /** See OrganizationSettingsRepository.reserveNextCreditNoteNumber. */
  reserveNextCreditNoteNumber(): Promise<number> {
    return this.organizationSettings.reserveNextCreditNoteNumber();
  }

  /** See OrganizationSettingsRepository.reserveNextQuotationNumber. */
  reserveNextQuotationNumber(): Promise<number> {
    return this.organizationSettings.reserveNextQuotationNumber();
  }

  async updateCurrentOrganizationSettings(
    dto: UpdateOrganizationSettingsDto,
    userId?: string,
  ) {
    const organizationId = this.requireOrganizationId();
    const settings = await this.organizationSettings.findForCurrentOrganization();
    if (!settings) {
      throw new NotFoundException('Organization settings not found');
    }

    const { timezone, ...settingsPatch } = dto;
    let updatedTimezone: string | undefined;

    if (timezone !== undefined) {
      const membership = userId
        ? await this.membershipsService.findMembership(userId, organizationId)
        : null;
      if (!membership || membership.role !== MembershipRole.OWNER) {
        throw new ForbiddenException(
          'Only an organization owner can change the business time zone',
        );
      }

      const organization = await this.organizationsRepository.findOne({
        where: { id: organizationId },
      });
      if (!organization) {
        throw new NotFoundException('Organization not found');
      }
      organization.timezone = timezone;
      await this.organizationsRepository.save(organization);
      updatedTimezone = timezone;
    }

    const savedSettings = await this.organizationSettings.mergeAndSave(settings, settingsPatch);
    return updatedTimezone !== undefined
      ? { ...savedSettings, timezone: updatedTimezone }
      : savedSettings;
  }

  private requireOrganizationId(): string {
    const organizationId = this.tenantContext.organizationId;
    if (!organizationId) {
      throw new Error('No organization context is set for this request');
    }
    return organizationId;
  }
}
