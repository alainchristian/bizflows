import { describe, expect, it } from 'vitest';
import { MembershipRole } from '../memberships/membership-role.enum.js';
import { Permission } from './permission.enum.js';
import { roleHasPermission } from './role-permissions.js';

describe('roleHasPermission', () => {
  it('grants owners every declared permission', () => {
    for (const permission of Object.values(Permission)) {
      expect(roleHasPermission(MembershipRole.OWNER, permission)).toBe(true);
    }
  });

  it('grants members no organization-management permissions', () => {
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.ORGANIZATIONS_MEMBERS_INVITE)).toBe(
      false,
    );
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.ORGANIZATIONS_MEMBERS_REMOVE)).toBe(
      false,
    );
    expect(
      roleHasPermission(MembershipRole.MEMBER, Permission.ORGANIZATIONS_MEMBERS_MANAGE_ROLES),
    ).toBe(false);
    expect(
      roleHasPermission(MembershipRole.MEMBER, Permission.ORGANIZATIONS_SETTINGS_MANAGE),
    ).toBe(false);
  });

  it('grants members everyday CRM permissions but not converting a lead', () => {
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.CRM_LEADS_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.CRM_LEADS_CREATE)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.CRM_CUSTOMERS_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.CRM_CUSTOMERS_MANAGE)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.CRM_LEADS_CONVERT)).toBe(false);
  });

  it('grants admins invite/remove and settings management, but not role management', () => {
    expect(
      roleHasPermission(MembershipRole.ADMIN, Permission.ORGANIZATIONS_MEMBERS_INVITE),
    ).toBe(true);
    expect(
      roleHasPermission(MembershipRole.ADMIN, Permission.ORGANIZATIONS_MEMBERS_REMOVE),
    ).toBe(true);
    expect(
      roleHasPermission(MembershipRole.ADMIN, Permission.ORGANIZATIONS_SETTINGS_MANAGE),
    ).toBe(true);
    expect(
      roleHasPermission(MembershipRole.ADMIN, Permission.ORGANIZATIONS_MEMBERS_MANAGE_ROLES),
    ).toBe(false);
  });

  it('grants admins full CRM access, including converting a lead', () => {
    expect(roleHasPermission(MembershipRole.ADMIN, Permission.CRM_LEADS_CONVERT)).toBe(true);
  });

  it('grants members full quotation access, unlike catalog/tax configuration', () => {
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.SALES_QUOTATIONS_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.SALES_QUOTATIONS_CREATE)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.SALES_QUOTATIONS_SEND)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.SALES_QUOTATIONS_MANAGE)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.SALES_CATALOG_ITEMS_CREATE)).toBe(
      false,
    );
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.SALES_TAX_RULES_VIEW)).toBe(false);
  });

  it('grants members routine invoice actions but not voiding or issuing credit notes', () => {
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.INVOICING_INVOICES_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.INVOICING_INVOICES_CREATE)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.INVOICING_INVOICES_SEND)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.INVOICING_INVOICES_MANAGE)).toBe(false);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.INVOICING_CREDIT_NOTES_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.INVOICING_CREDIT_NOTES_CREATE)).toBe(
      false,
    );
  });

  it('grants admins voiding invoices and issuing credit notes', () => {
    expect(roleHasPermission(MembershipRole.ADMIN, Permission.INVOICING_INVOICES_MANAGE)).toBe(true);
    expect(roleHasPermission(MembershipRole.ADMIN, Permission.INVOICING_CREDIT_NOTES_CREATE)).toBe(
      true,
    );
  });

  it('grants owner and admin reporting view/export permissions, and denies members', () => {
    expect(roleHasPermission(MembershipRole.OWNER, Permission.REPORTS_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.OWNER, Permission.REPORTS_EXPORT)).toBe(true);
    expect(roleHasPermission(MembershipRole.ADMIN, Permission.REPORTS_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.ADMIN, Permission.REPORTS_EXPORT)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.REPORTS_VIEW)).toBe(false);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.REPORTS_EXPORT)).toBe(false);
  });

  it('grants members expense add/view and category view, while restricting edit/void and category management to owner/admin', () => {
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.EXPENSES_EXPENSES_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.EXPENSES_EXPENSES_CREATE)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.EXPENSES_CATEGORIES_VIEW)).toBe(true);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.EXPENSES_EXPENSES_MANAGE)).toBe(false);
    expect(roleHasPermission(MembershipRole.MEMBER, Permission.EXPENSES_CATEGORIES_MANAGE)).toBe(false);

    expect(roleHasPermission(MembershipRole.ADMIN, Permission.EXPENSES_EXPENSES_MANAGE)).toBe(true);
    expect(roleHasPermission(MembershipRole.ADMIN, Permission.EXPENSES_CATEGORIES_MANAGE)).toBe(true);
  });
});
