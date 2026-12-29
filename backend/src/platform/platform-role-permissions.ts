import { PlatformPermission } from './platform-permission.enum.js';
import { PlatformRole } from './platform-role.enum.js';

export const PLATFORM_ROLE_PERMISSIONS: Record<
  PlatformRole,
  ReadonlySet<PlatformPermission>
> = {
  [PlatformRole.OWNER]: new Set<PlatformPermission>([
    PlatformPermission.PLATFORM_OVERVIEW_VIEW,
    PlatformPermission.PLATFORM_AUDIT_LOGS_VIEW,
    PlatformPermission.PLATFORM_ORGANIZATIONS_READ,
    PlatformPermission.PLATFORM_ORGANIZATIONS_MANAGE,
    PlatformPermission.PLATFORM_PLANS_MANAGE,
    PlatformPermission.PLATFORM_BILLING_RECORD,
  ]),
};

export function platformRoleHasPermission(
  role: PlatformRole,
  permission: PlatformPermission,
): boolean {
  return PLATFORM_ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}
