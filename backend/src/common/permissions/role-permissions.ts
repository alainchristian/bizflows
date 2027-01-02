import { MembershipRole } from '../memberships/membership-role.enum.js';
import { Permission } from './permission.enum.js';

/**
 * CRM permissions are deliberately open to every role, `member` included --
 * entering leads/customers and logging notes is normal day-to-day work for
 * anyone on the team, not an administrative function, so gating it the way
 * team management is gated would make the product unusable for its primary
 * users. `crm.leads.convert` is the one exception: turning a lead into a
 * customer is a more consequential, commit-like action, so it's held back
 * to owner/admin -- giving this module its own genuine role boundary to
 * test, the same way `organizations.members.manage_roles` is owner-only.
 *
 * Catalog is the opposite shape: item prices/SKUs feed directly into what
 * customers get quoted and billed, so creating/editing them is held back
 * to owner/admin -- a member can view the catalog (needed to build a
 * quotation in Step 8) but not change it.
 *
 * Tax rules go a step further and are owner/admin-only end to end,
 * including view: unlike catalog prices, a member doesn't need to browse
 * the tax configuration screen to do their job -- they'll see correct
 * tax totals on a quotation/invoice without ever touching this screen --
 * and tax setup is a compliance-sensitive admin function closer to team
 * management than to day-to-day sales data entry.
 *
 * Quotations are the opposite of catalog/tax rules again: building and
 * sending a quote to a customer -- and recording that they accepted,
 * rejected, or that it lapsed -- is normal day-to-day sales work, the same
 * category as CRM leads/customers, not a configuration surface. A
 * quotation only *consumes* catalog prices/tax rules (snapshotted at
 * creation, see docs/architecture/tax-engine.md); it never changes them.
 * So `sales.quotations.*` is open to every role, unlike
 * `sales.catalog_items.*`/`sales.tax_rules.*`.
 *
 * Invoicing splits the difference: creating, editing-while-draft, and
 * sending an invoice is the same routine, day-to-day sales/bookkeeping
 * work as quotations, so `invoicing.invoices.{view,create,send}` are open
 * to every role. `invoicing.invoices.manage` (void) and
 * `invoicing.credit_notes.create` are held back to owner/admin, though --
 * voiding an already-issued invoice number or issuing a credit
 * (a refund/correction against an official financial record) is a
 * financial control point, not routine entry, the same category as
 * `crm.leads.convert` or `organizations.members.manage_roles`. A member
 * can still *view* credit notes (needed to answer a customer's question
 * about their account) without being able to issue one.
 */
const ROLE_PERMISSIONS: Record<MembershipRole, ReadonlySet<Permission>> = {
  [MembershipRole.OWNER]: new Set(Object.values(Permission)),
  [MembershipRole.ADMIN]: new Set([
    Permission.ORGANIZATIONS_MEMBERS_INVITE,
    Permission.ORGANIZATIONS_MEMBERS_REMOVE,
    Permission.ORGANIZATIONS_SETTINGS_MANAGE,
    Permission.CRM_LEADS_VIEW,
    Permission.CRM_LEADS_CREATE,
    Permission.CRM_LEADS_CONVERT,
    Permission.CRM_CUSTOMERS_VIEW,
    Permission.CRM_CUSTOMERS_MANAGE,
    Permission.SALES_CATALOG_ITEMS_VIEW,
    Permission.SALES_CATALOG_ITEMS_CREATE,
    Permission.SALES_CATALOG_ITEMS_MANAGE,
    Permission.SALES_TAX_RULES_VIEW,
    Permission.SALES_TAX_RULES_CREATE,
    Permission.SALES_TAX_RULES_MANAGE,
    Permission.SALES_QUOTATIONS_VIEW,
    Permission.SALES_QUOTATIONS_CREATE,
    Permission.SALES_QUOTATIONS_SEND,
    Permission.SALES_QUOTATIONS_MANAGE,
    Permission.INVOICING_INVOICES_VIEW,
    Permission.INVOICING_INVOICES_CREATE,
    Permission.INVOICING_INVOICES_SEND,
    Permission.INVOICING_INVOICES_MANAGE,
    Permission.INVOICING_CREDIT_NOTES_VIEW,
    Permission.INVOICING_CREDIT_NOTES_CREATE,
    Permission.PAYMENTS_PAYMENTS_VIEW,
    Permission.PAYMENTS_PAYMENTS_CREATE,
    Permission.PAYMENTS_PAYMENTS_REFUND,
    Permission.REPORTS_VIEW,
    Permission.REPORTS_EXPORT,
    Permission.EXPENSES_EXPENSES_VIEW,
    Permission.EXPENSES_EXPENSES_CREATE,
    Permission.EXPENSES_EXPENSES_MANAGE,
    Permission.EXPENSES_CATEGORIES_VIEW,
    Permission.EXPENSES_CATEGORIES_MANAGE,
  ]),
  [MembershipRole.MEMBER]: new Set([
    Permission.CRM_LEADS_VIEW,
    Permission.CRM_LEADS_CREATE,
    Permission.CRM_CUSTOMERS_VIEW,
    Permission.CRM_CUSTOMERS_MANAGE,
    Permission.SALES_CATALOG_ITEMS_VIEW,
    Permission.SALES_QUOTATIONS_VIEW,
    Permission.SALES_QUOTATIONS_CREATE,
    Permission.SALES_QUOTATIONS_SEND,
    Permission.SALES_QUOTATIONS_MANAGE,
    Permission.INVOICING_INVOICES_VIEW,
    Permission.INVOICING_INVOICES_CREATE,
    Permission.INVOICING_INVOICES_SEND,
    Permission.INVOICING_CREDIT_NOTES_VIEW,
    Permission.PAYMENTS_PAYMENTS_VIEW,
    Permission.PAYMENTS_PAYMENTS_CREATE,
    Permission.EXPENSES_EXPENSES_VIEW,
    Permission.EXPENSES_EXPENSES_CREATE,
    Permission.EXPENSES_CATEGORIES_VIEW,
  ]),
};

export function roleHasPermission(role: MembershipRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}
