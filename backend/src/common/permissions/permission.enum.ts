/**
 * MVP RBAC is a static role -> permission-set mapping (see
 * `role-permissions.ts`), not a `permissions`/`roles` database table --
 * per CLAUDE.md's own suggestion ("a simpler role-enum-based approach for
 * MVP") and the build order's "your call, document it" framing. There is
 * exactly one fixed role enum (`MembershipRole`, from Step 3) per
 * membership; permissions are derived from that role in code, not stored.
 * This is deliberately not extensible to custom per-organization roles --
 * that's a real feature (blueprint Section labels it Phase 2: "support
 * custom roles Phase 2"), not something to half-build now. When custom
 * roles are actually needed, this file and `role-permissions.ts` are the
 * two places that change; nothing about `PermissionGuard` or
 * `@RequirePermission` would need to.
 *
 * Naming convention: `module.resource.action`, all lowercase, `_` within a
 * word (e.g. `manage_roles`). `module` matches the owning backend module
 * directory (`organizations`, `crm`, ...); `resource` is the thing being
 * acted on within it; `action` is the verb. Every permission added here
 * (by this module or any future one) should fit that shape -- it's what
 * keeps the map legible as more modules add to it. (Step 4 originally
 * shipped the `members.*` permissions without the module prefix; they were
 * renamed to `organizations.members.*` once this convention was made
 * explicit, while there was still no cost to renaming.)
 */
export enum Permission {
  ORGANIZATIONS_MEMBERS_INVITE = 'organizations.members.invite',
  ORGANIZATIONS_MEMBERS_REMOVE = 'organizations.members.remove',
  ORGANIZATIONS_MEMBERS_MANAGE_ROLES = 'organizations.members.manage_roles',
  /** Updating organization-level settings (invoice prefix, date format, default pricing) is owner/admin-only. */
  ORGANIZATIONS_SETTINGS_MANAGE = 'organizations.settings.manage',

  CRM_LEADS_VIEW = 'crm.leads.view',
  CRM_LEADS_CREATE = 'crm.leads.create',
  CRM_LEADS_CONVERT = 'crm.leads.convert',
  CRM_CUSTOMERS_VIEW = 'crm.customers.view',
  CRM_CUSTOMERS_MANAGE = 'crm.customers.manage',

  SALES_CATALOG_ITEMS_VIEW = 'sales.catalog_items.view',
  SALES_CATALOG_ITEMS_CREATE = 'sales.catalog_items.create',
  SALES_CATALOG_ITEMS_MANAGE = 'sales.catalog_items.manage',

  SALES_TAX_RULES_VIEW = 'sales.tax_rules.view',
  SALES_TAX_RULES_CREATE = 'sales.tax_rules.create',
  SALES_TAX_RULES_MANAGE = 'sales.tax_rules.manage',

  SALES_QUOTATIONS_VIEW = 'sales.quotations.view',
  SALES_QUOTATIONS_CREATE = 'sales.quotations.create',
  SALES_QUOTATIONS_SEND = 'sales.quotations.send',
  /** Editing a draft's items/customer/notes, and recording accept/reject/expire -- see role-permissions.ts. */
  SALES_QUOTATIONS_MANAGE = 'sales.quotations.manage',

  INVOICING_INVOICES_VIEW = 'invoicing.invoices.view',
  /** Create (standalone or converted from a quotation) and edit a still-draft invoice -- see role-permissions.ts. */
  INVOICING_INVOICES_CREATE = 'invoicing.invoices.create',
  INVOICING_INVOICES_SEND = 'invoicing.invoices.send',
  /** Void -- the one invoice action gated beyond create/send; see role-permissions.ts. */
  INVOICING_INVOICES_MANAGE = 'invoicing.invoices.manage',

  INVOICING_CREDIT_NOTES_VIEW = 'invoicing.credit_notes.view',
  INVOICING_CREDIT_NOTES_CREATE = 'invoicing.credit_notes.create',

  PAYMENTS_PAYMENTS_VIEW = 'payments.payments.view',
  PAYMENTS_PAYMENTS_CREATE = 'payments.payments.create',
  /** Refunding a recorded customer payment is an owner/admin financial control point. */
  PAYMENTS_PAYMENTS_REFUND = 'payments.payments.refund',

  /** Management reporting and financial exports are commercially sensitive (owner/admin only). */
  REPORTS_VIEW = 'reports.reports.view',
  REPORTS_EXPORT = 'reports.reports.export',

  /** Expenses: members can add and view their own; owners/admins can view all, edit, void, and manage categories. */
  EXPENSES_EXPENSES_VIEW = 'expenses.expenses.view',
  EXPENSES_EXPENSES_CREATE = 'expenses.expenses.create',
  EXPENSES_EXPENSES_MANAGE = 'expenses.expenses.manage',
  EXPENSES_CATEGORIES_VIEW = 'expenses.categories.view',
  EXPENSES_CATEGORIES_MANAGE = 'expenses.categories.manage',
}
