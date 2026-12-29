import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { OrganizationStatusValue } from '../common/organization-status.js';
import { PlatformDataSourceService } from './platform-data-source.service.js';

export interface PlatformOrganizationListItem {
  id: string;
  name: string;
  countryCode: string;
  baseCurrency: string;
  timezone: string;
  industry: string | null;
  createdAt: string;
  status: OrganizationStatusValue;
  memberCount: number;
  ownerName: string | null;
  ownerEmail: string | null;
}

export interface PlatformOrganizationMember {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface PlatformOrganizationDetail extends PlatformOrganizationListItem {
  suspendedReason: string | null;
  suspendedAt: string | null;
  members: PlatformOrganizationMember[];
}

interface RawOrgListRow {
  id: string;
  name: string;
  country_code: string;
  base_currency: string;
  timezone: string;
  industry: string | null;
  created_at: Date | string;
  status: OrganizationStatusValue;
  member_count: string | number;
  owner_name: string | null;
  owner_email: string | null;
}

interface RawOrgDetailRow extends RawOrgListRow {
  suspended_reason: string | null;
  suspended_at: Date | string | null;
}

interface RawMemberRow {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  created_at: Date | string;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapListRow(row: RawOrgListRow): PlatformOrganizationListItem {
  return {
    id: row.id,
    name: row.name,
    countryCode: row.country_code,
    baseCurrency: row.base_currency,
    timezone: row.timezone,
    industry: row.industry,
    createdAt: toIso(row.created_at)!,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    memberCount: Number(row.member_count),
    ownerName: row.owner_name,
    ownerEmail: row.owner_email,
  };
}

@Injectable()
export class PlatformOrganizationsService {
  constructor(private readonly platformDataSource: PlatformDataSourceService) {}

  async list(params: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: OrganizationStatusValue;
  }): Promise<{
    data: PlatformOrganizationListItem[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
    summary: { totalOrganizations: number; suspendedOrganizations: number };
  }> {
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 25;
    const whereClauses: string[] = [];
    const values: unknown[] = [];

    if (params.search && params.search.length > 0) {
      values.push(`%${params.search}%`);
      whereClauses.push(`o.name ILIKE $${values.length}`);
    }

    if (params.status) {
      values.push(params.status);
      whereClauses.push(`COALESCE(os.status::text, 'active') = $${values.length}`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const countRows = await this.platformDataSource.query<Array<{ total: string }>>(
      `SELECT COUNT(*)::text AS total
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id
       ${whereSql}`,
      values,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const summaryRows = await this.platformDataSource.query<
      Array<{ total_orgs: string; suspended_orgs: string }>
    >(
      `SELECT
         COUNT(*)::text AS total_orgs,
         COUNT(*) FILTER (WHERE os.status = 'suspended')::text AS suspended_orgs
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id`,
    );

    const limitParam = values.length + 1;
    const offsetParam = values.length + 2;
    const rows = await this.platformDataSource.query<RawOrgListRow[]>(
      `SELECT
         o.id,
         o.name,
         o.country_code,
         o.base_currency,
         o.timezone,
         o.industry,
         o.created_at::timestamptz AS created_at,
         COALESCE(os.status::text, 'active') AS status,
         (SELECT COUNT(*) FROM memberships m WHERE m.organization_id = o.id) AS member_count,
         owner_info.full_name AS owner_name,
         owner_info.email AS owner_email
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id
       LEFT JOIN LATERAL (
         SELECT u.full_name, u.email
         FROM memberships m
         INNER JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = o.id AND m.role = 'owner'
         ORDER BY m.created_at ASC
         LIMIT 1
       ) owner_info ON true
       ${whereSql}
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...values, pageSize, (page - 1) * pageSize],
    );

    return {
      data: rows.map(mapListRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      },
      summary: {
        totalOrganizations: Number(summaryRows[0]?.total_orgs ?? 0),
        suspendedOrganizations: Number(summaryRows[0]?.suspended_orgs ?? 0),
      },
    };
  }

  async findById(organizationId: string): Promise<PlatformOrganizationDetail> {
    const rows = await this.platformDataSource.query<RawOrgDetailRow[]>(
      `SELECT
         o.id,
         o.name,
         o.country_code,
         o.base_currency,
         o.timezone,
         o.industry,
         o.created_at::timestamptz AS created_at,
         COALESCE(os.status::text, 'active') AS status,
         CASE WHEN os.status = 'suspended' THEN os.reason ELSE NULL END AS suspended_reason,
         CASE WHEN os.status = 'suspended' THEN os.changed_at ELSE NULL END AS suspended_at,
         (SELECT COUNT(*) FROM memberships m WHERE m.organization_id = o.id) AS member_count,
         owner_info.full_name AS owner_name,
         owner_info.email AS owner_email
       FROM organizations o
       LEFT JOIN organization_status os ON os.organization_id = o.id
       LEFT JOIN LATERAL (
         SELECT u.full_name, u.email
         FROM memberships m
         INNER JOIN users u ON u.id = m.user_id
         WHERE m.organization_id = o.id AND m.role = 'owner'
         ORDER BY m.created_at ASC
         LIMIT 1
       ) owner_info ON true
       WHERE o.id = $1`,
      [organizationId],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Organization not found');
    }

    const memberRows = await this.platformDataSource.query<RawMemberRow[]>(
      `SELECT m.user_id, u.full_name, u.email, m.role::text AS role, m.created_at::timestamptz AS created_at
       FROM memberships m
       INNER JOIN users u ON u.id = m.user_id
       WHERE m.organization_id = $1
       ORDER BY
         CASE m.role::text WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END ASC,
         m.created_at ASC`,
      [organizationId],
    );

    const base = mapListRow(rows[0]);
    return {
      ...base,
      suspendedReason: rows[0].suspended_reason,
      suspendedAt: toIso(rows[0].suspended_at),
      members: memberRows.map((m) => ({
        userId: m.user_id,
        fullName: m.full_name,
        email: m.email,
        role: m.role,
        createdAt: toIso(m.created_at)!,
      })),
    };
  }

  async suspend(
    organizationId: string,
    reason: string,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<PlatformOrganizationDetail> {
    await this.platformDataSource.transaction(async (manager) => {
      const orgRows: Array<{ id: string; name: string }> = await manager.query(
        'SELECT id, name FROM organizations WHERE id = $1',
        [organizationId],
      );
      if (orgRows.length === 0) {
        throw new NotFoundException('Organization not found');
      }

      // Atomic conditional upsert: PostgreSQL's unique PK speculative lock
      // serializes concurrent first-time suspends on the same organization_id,
      // and WHERE organization_status.status <> 'suspended' ensures at most
      // one request transitions the row; all others receive 0 rows -> 409.
      const updated: Array<{ organization_id: string }> = await manager.query(
        `INSERT INTO organization_status
           (organization_id, status, reason, changed_at, changed_by_platform_user_id)
         VALUES ($1, 'suspended', $2, now(), $3)
         ON CONFLICT (organization_id)
         DO UPDATE SET
           status = 'suspended',
           reason = EXCLUDED.reason,
           changed_at = now(),
           changed_by_platform_user_id = EXCLUDED.changed_by_platform_user_id
         WHERE organization_status.status <> 'suspended'
         RETURNING organization_id`,
        [organizationId, reason, actorPlatformUserId],
      );
      if (updated.length === 0) {
        throw new ConflictException('Organization is already suspended');
      }

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.organization_suspended',
          'organization',
          organizationId,
          JSON.stringify({ organizationName: orgRows[0].name, reason }),
          ip,
        ],
      );
    });

    return this.findById(organizationId);
  }

  async reactivate(
    organizationId: string,
    actorPlatformUserId: string,
    ip: string | null,
  ): Promise<PlatformOrganizationDetail> {
    await this.platformDataSource.transaction(async (manager) => {
      const orgRows: Array<{ id: string; name: string }> = await manager.query(
        'SELECT id, name FROM organizations WHERE id = $1',
        [organizationId],
      );
      if (orgRows.length === 0) {
        throw new NotFoundException('Organization not found');
      }

      const statusRows: Array<{ status: OrganizationStatusValue; reason: string | null }> =
        await manager.query(
          'SELECT status, reason FROM organization_status WHERE organization_id = $1 FOR UPDATE',
          [organizationId],
        );
      if (statusRows.length === 0 || statusRows[0].status !== 'suspended') {
        throw new ConflictException('Organization is already active');
      }

      const updated: Array<{ organization_id: string }> = await manager.query(
        `UPDATE organization_status
         SET status = 'active',
             reason = NULL,
             changed_at = now(),
             changed_by_platform_user_id = $2
         WHERE organization_id = $1
           AND status = 'suspended'
         RETURNING organization_id`,
        [organizationId, actorPlatformUserId],
      );
      if (updated.length === 0) {
        throw new ConflictException('Organization is already active');
      }

      await manager.query(
        `INSERT INTO platform_audit_logs
           (actor_platform_user_id, action, entity_type, entity_id, metadata, ip)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [
          actorPlatformUserId,
          'platform.organization_reactivated',
          'organization',
          organizationId,
          JSON.stringify({
            organizationName: orgRows[0].name,
            previousReason: statusRows[0].reason,
          }),
          ip,
        ],
      );
    });

    return this.findById(organizationId);
  }
}
