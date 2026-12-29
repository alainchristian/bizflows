import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export type OrganizationStatusValue = 'active' | 'suspended';

export const ORGANIZATION_SUSPENDED_CODE = 'ORGANIZATION_SUSPENDED';
export const ORGANIZATION_SUSPENDED_MESSAGE =
  'This business is suspended. You can view and download, but not make changes.';

const READ_ONLY_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isReadOnlyHttpMethod(method: string | undefined): boolean {
  if (!method) return false;
  return READ_ONLY_HTTP_METHODS.has(method.toUpperCase());
}

/**
 * Reads the current status for `organizationId` directly from
 * `organization_status` (never cached, never read from JWT). No row means
 * `'active'`. Selects ONLY the `status` column to respect `bizflow_app`'s
 * column-level SELECT grant.
 */
export async function getOrganizationStatus(
  manager: EntityManager,
  organizationId: string,
): Promise<OrganizationStatusValue> {
  const rows: Array<{ status: OrganizationStatusValue }> = await manager.query(
    'SELECT status FROM organization_status WHERE organization_id = $1',
    [organizationId],
  );
  return rows[0]?.status === 'suspended' ? 'suspended' : 'active';
}

export function createOrganizationSuspendedException(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code: ORGANIZATION_SUSPENDED_CODE,
    message: ORGANIZATION_SUSPENDED_MESSAGE,
  });
}

export async function assertOrganizationNotSuspended(
  manager: EntityManager,
  organizationId: string,
): Promise<void> {
  const status = await getOrganizationStatus(manager, organizationId);
  if (status === 'suspended') {
    throw createOrganizationSuspendedException();
  }
}
