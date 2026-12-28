# BizFlow — Design System & UI/UX Audit

## Phase 1 — Existing Application Audit

### Implemented Backend & Frontend Modules (Verified)
- **Auth & Users**: `/login`, `/register`, `/account`, `/invitations/:id/accept` (JWT access/refresh, multi-org).
- **Organizations & Team RBAC**: `/organizations/new`, `/team` (Owner, Admin, Member roles enforced via PostgreSQL RLS + `PermissionGuard`).
- **CRM**: `/crm/leads` (create, status badges, convert to customer), `/crm/customers`, `/crm/customers/:id` (contacts, timestamped notes).
- **Sales & Catalog**: `/catalog` (products/services, integer minor-unit pricing, SKU, active toggle, tax rule assignment), `/tax-rules` (inclusive/exclusive basis-point tax rules).
- **Quotations**: `/quotations`, `/quotations/new`, `/quotations/:id` (snapshotted line items, status lifecycle, PDF download, convert to invoice).
- **Invoicing**: `/invoices`, `/invoices/new`, `/invoices/:id` (concurrency-safe numbering, status lifecycle, void, PDF download, credit notes, scheduled overdue transition).
- **Overview**: `/overview` (aggregates live data across leads, customers, quotations, and invoices).

> **Scope discipline**: Payments, Inventory/Stock movements, Expenses, and Financial Reports are future roadmap modules (Step 10+) and are clearly distinguished from implemented MVP features.

### Identified Design Weaknesses (Prior State)
1. **No Dark Theme**: Only a single light-mode palette existed with no theme switcher or dark semantic tokens.
2. **Missing Top Utility Bar & Global Navigation Aids**: No breadcrumbs/page context, no `⌘K` global quick-search/command palette, no quick-create menu, and no collapsible sidebar.
3. **Table Filter & Action Depth**: Tables had text search and sorting, but lacked status filter pills, consistent dot-status badges, right-aligned financial columns, and clean empty/loading/error patterns.
4. **Destructive Action Safety**: Actions like voiding an invoice fired immediately without a confirmation dialog.
5. **Customer Profile Context**: `CustomerDetailPage` only displayed contacts and notes, without surfacing that customer's related quotations and invoices.
6. **No Living Design Reference**: No dedicated, interactive `design-guidelines/` specification for tokens, component states, tables, forms, responsive breakpoints, or dark-mode parity.

---

## Phase 2 — BizFlow Design Identity & Token Architecture

- **Benchmark**: Precision of Linear, financial clarity of Stripe, restraint of Vercel, operational efficiency of Ramp — aligned with the provided cobalt-blue enterprise reference gallery.
- **Primary Brand**: Cobalt Blue (`#2563EB` light / `#3B82F6` dark) with restrained neutral surfaces (`#F8FAFC` / `#FFFFFF` in light; `#0B0E14` / `#111622` in dark).
- **Typography**: `Inter` for UI and headings, `JetBrains Mono` (`tabular-nums`) for all currency amounts, rates, invoice numbers, and dates.
- **Interactive Reference Section**: Accessible at `/design-guidelines` (8 interactive React screens inside `frontend/src/design-guidelines/`), separate from normal business navigation.
