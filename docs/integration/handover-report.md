# BizFlow — Technical Review & Development Handover Report

*Prepared from read-only inspection of `d:\projects\bizflows` at commit `957fc23`.*

---

## 1. Current Repository, Branch & Git History

- **Workspace Path:** `d:\projects\bizflows`
- **Remote `origin`:** `https://github.com/alainchristian/bizflows.git`
- **Branch:** `main` (pushed and up to date with `origin/main`)
- **Working Tree Status (`git status --short`):** Clean at commit `957fc23` (`backend/.env`, `backend/.local-storage/`, and `backend/.local-mail/` are git-ignored).
- **Recent Commits (`git log -10 --oneline`):**
  1. `957fc23` — Feature parity audit + Step 10 Payments (RLS, partial/full reconciliation, payment links, refunds, audit logs, and frontend UI)
  2. `17dd7e7` — Premium SaaS UI/UX redesign (light/dark themes, 8 design-guidelines screens, Command-K, auto JWT refresh, and demo seed script)
  3. `a029aad` — Native no-Docker setup, Steps 8-9 (quotations/invoicing/audit), and Swiss Financial Press UI redesign
  4. `92ada41` — Step 7: Tax Engine (basic)
  5. `2de990a` — Add shared optional-field zod helper + Step 6: Catalog (Products & Services)
  6. `9f69e65` — Step 3 follow-ups, invitation expiry, permission renaming + Step 5: CRM Core
  7. `07110d2` — Step 3 verification + Step 4: Users, Roles & Permissions
  8. `ac0efbf` — Step 3: Multi-Tenancy & Organizations
  9. `fee7341` — Step 2: Authentication
  10. `4b38fa5` — Add Docker healthchecks for api and frontend services

---

## 2. Work Completed So Far

1. **Native Windows (No-Docker) Runtime:** Removed Dockerfiles and `docker-compose.yml`; configured local PostgreSQL 16 (port `5432`), Memurai (Redis-compatible, port `6379`), local HMAC-signed PDF storage (`backend/src/common/storage/local-storage.provider.ts`, `backend/src/common/storage/local-files.controller.ts`), `.eml` file email delivery (`backend/src/common/email/file-email.provider.ts`), and PowerShell scripts (`scripts/setup-db.ps1`, `scripts/start-dev.ps1`, `scripts/seed-demo.ps1`).
2. **Backend Core Modules (Steps 1–10):** Auth, Users, Organizations & Team Invitations/RBAC, CRM, Catalog, Tax Engine, Quotations, Invoicing + Credit Notes + BullMQ Overdue Scheduler, Append-Only Audit Logs, and Payments (manual/partial/full reconciliation, provider adapter, payment links, refunds).
3. **Frontend Redesign & Design System:** Light + Dark semantic tokens, collapsible sidebar, top utility bar with breadcrumbs & `⌘K` Command Palette, automatic `401` JWT refresh, Operational Dashboard (`/overview`), 8 interactive Design Guidelines screens (`/design-guidelines`), and full UI coverage for all implemented modules.
4. **Parity Audit & Integration Docs:** `docs/integration/feature-parity-matrix.md` and `docs/integration/integration-report.md`.

---

## 3. Features Fully Functional (Backend + DB/RLS + Frontend + Tests Verified)

| Feature | Evidence / Verification |
|---|---|
| **Auth & Session Refresh** | `backend/test/auth.e2e-spec.ts`, `backend/src/auth/auth.service.spec.ts`, `frontend/src/pages/auth/LoginPage.test.tsx`, `RegisterPage.test.tsx`; auto-refresh on `401` in `frontend/src/lib/api.ts` |
| **Organizations & Multi-Tenancy** | `backend/test/organizations.e2e-spec.ts`, `backend/test/tenant-isolation.e2e-spec.ts`, `frontend/src/pages/organizations/CreateOrganizationPage.test.tsx`, `OrgSwitcher.test.tsx` |
| **Team, Roles & Invitations (RBAC)** | `backend/test/team.e2e-spec.ts`, `backend/src/common/permissions/role-permissions.spec.ts`, `permission.guard.spec.ts` |
| **CRM (Leads, Conversion, Customers, Contacts, Notes)** | `backend/test/crm.e2e-spec.ts`, `leads.service.spec.ts`, `customers.service.spec.ts`, `LeadsPage.test.tsx`; live customer detail shows related invoices & quotations |
| **Catalog (Products & Services)** | `backend/test/catalog.e2e-spec.ts`, `catalog-items.service.spec.ts`, `CatalogPage.test.tsx` |
| **Tax Engine (Inclusive/Exclusive Basis Points)** | `backend/test/tax.e2e-spec.ts`, `tax-calculation.service.spec.ts` (16 tests), `tax-rules.service.spec.ts`, `TaxRulesPage.test.tsx` |
| **Quotations (Snapshotted Items, State Machine, PDF, Email)** | `backend/test/quotations.e2e-spec.ts`, `quotations.service.spec.ts`, `quotation-status.state-machine.spec.ts`, `QuotationsPage.test.tsx`, `QuotationBuilderPage.test.tsx` |
| **Invoicing, Credit Notes, Audit Logs & Overdue Job** | `backend/test/invoicing.e2e-spec.ts` (16 tests incl. 15-way concurrent numbering & `FOR UPDATE SKIP LOCKED`), `invoices.service.spec.ts`, `credit-notes.service.spec.ts`, `invoice-status.state-machine.spec.ts`, `InvoicesPage.test.tsx`, `InvoiceBuilderPage.test.tsx` |
| **Payments (Manual, Partial/Full Reconciliation, Links, Refunds)** | `backend/test/payments.e2e-spec.ts` (3 tests incl. RBAC & RLS isolation), `payments.service.spec.ts` (5 tests), live seeded payments reconciled `INV-0004` → `paid` & `INV-0002` → `partially_paid` |

---

## 4. Features Partially Implemented

- **Online Payment Gateway (Step 10):** The `PaymentProvider` adapter interface (`backend/src/payments/providers/payment-provider.interface.ts`) and `ManualPaymentProvider` are implemented, but **no live Stripe adapter or Stripe webhook handler** exists yet.
- **Dashboard / Reports (Step 11):** `frontend/src/pages/OverviewPage.tsx` computes real KPIs and invoice status distributions client-side from live `/invoices`, `/payments`, `/quotations`, `/crm/leads`, and `/crm/customers` endpoints. Dedicated backend aggregation endpoints, Redis caching, time-series revenue charts, and CSV export (`reports` module) are not yet built.
- **Draft Editing UI:** Backend supports `PATCH /sales/quotations/:id` and `PATCH /invoicing/invoices/:id` for draft documents; the frontend currently provides creation and detail/status actions, without a dedicated "Edit draft" screen.
- **Organization Settings UI:** Backend supports `PATCH /organizations/current/settings`; no dedicated Organization Settings edit form is wired in the frontend yet.
- **Password Reset:** Not yet implemented (not part of Step 2 MVP scope).

---

## 5. Features That Are UI-Only or Using Mock Data

- **Marketing Landing Page (`frontend/src/pages/HomePage.tsx`):** Contains an interactive client-side quotation/invoice calculator specimen and static SaaS pricing tiers (Solo/Studio/Business) for product marketing.
- **Design Guidelines Reference Section (`/design-guidelines/*`):** All 8 screens under `frontend/src/design-guidelines/screens/` intentionally use static/interactive demonstration data to document visual and component standards; isolated from business navigation.
- **Production Workspace Screens:** **Zero** workspace screens use hardcoded mock data—every operational screen (`/overview`, `/crm/*`, `/catalog`, `/tax-rules`, `/quotations/*`, `/invoices/*`, `/payments`, `/team`, `/account`) fetches live PostgreSQL data via `/api/v1`.

---

## 6. Backend Modules & API Endpoints (`/api/v1`)

Global prefix `api/v1` configured in `backend/src/main.ts`; root module in `backend/src/app.module.ts`.

| Module / Controller | Endpoints |
|---|---|
| `health` (`backend/src/health/health.controller.ts`) | `GET /health` |
| `common/storage` (`backend/src/common/storage/local-files.controller.ts`) | `GET /files/local` (HMAC-signed, `STORAGE_DRIVER=local` only) |
| `auth` (`backend/src/auth/auth.controller.ts`) | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` |
| `organizations` (`backend/src/organizations/organizations.controller.ts`) | `POST /organizations`, `GET /organizations`, `GET /organizations/current`, `PATCH /organizations/current/settings` |
| `organizations/team` (`backend/src/organizations/team.controller.ts`, `invitation-accept.controller.ts`) | `GET /organizations/current/members`, `PATCH /organizations/current/members/:membershipId/role`, `DELETE /organizations/current/members/:membershipId`, `POST /organizations/current/invitations`, `GET /organizations/current/invitations`, `DELETE /organizations/current/invitations/:id`, `POST /invitations/:id/accept` |
| `crm` (`backend/src/crm/leads.controller.ts`, `customers.controller.ts`) | `POST/GET /crm/leads`, `GET /crm/leads/:id`, `POST /crm/leads/:id/convert`, `GET /crm/customers`, `GET /crm/customers/:id`, `POST /crm/customers/:id/contacts`, `POST /crm/customers/:id/notes` |
| `sales` (`catalog-items.controller.ts`, `tax-rules.controller.ts`, `quotations/quotations.controller.ts`) | `GET/POST /sales/catalog-items`, `GET/PATCH /sales/catalog-items/:id`; `GET/POST /sales/tax-rules`, `GET/PATCH /sales/tax-rules/:id`; `GET/POST /sales/quotations`, `GET/PATCH /sales/quotations/:id`, `GET /sales/quotations/:id/pdf`, `POST /sales/quotations/:id/{send,accept,reject,expire}` |
| `invoicing` (`invoices.controller.ts`, `credit-notes.controller.ts`) | `GET/POST /invoicing/invoices`, `POST /invoicing/invoices/from-quotation/:quotationId`, `GET/PATCH /invoicing/invoices/:id`, `GET /invoicing/invoices/:id/pdf`, `POST /invoicing/invoices/:id/{send,void}`, `GET/POST /invoicing/invoices/:invoiceId/credit-notes` |
| `payments` (`backend/src/payments/payments.controller.ts`) | `GET/POST /payments`, `GET /payments/:id`, `GET /payments/invoice/:invoiceId`, `POST /payments/invoice/:invoiceId/link`, `POST /payments/:id/refund` |
| `audit` (`backend/src/audit/audit.service.ts`) | Internal service (no public HTTP controller); writes to append-only `audit_logs` |

---

## 7. Database Schema & Migrations

13 TypeORM migrations in `backend/src/database/migrations/` (all 13 applied to local PostgreSQL 16 `bizflow` database; data source at `backend/src/database/data-source.ts`):

1. `1788546886153-CreateUsers.ts` — `users` (global identity)
2. `1788549000000-CreateAppRole.ts` — unprivileged `bizflow_app` role (`NOBYPASSRLS`)
3. `1788549595845-CreateOrganizations.ts` — `organizations`, `organization_settings`, `memberships` + RLS
4. `1788554058164-CreateInvitations.ts` — `invitations` + RLS
5. `1788556107798-AddInvitationExpiry.ts` — `invitations.expires_at`
6. `1788556753838-CreateCrm.ts` — `leads`, `customers`, `contacts`, `customer_notes` + RLS
7. `1788587645099-CreateCatalogItems.ts` — `catalog_items` + RLS
8. `1788588777066-CreateTaxRules.ts` — `tax_rules` + `catalog_items.tax_rule_id` FK + RLS
9. `1788591797850-CreateQuotations.ts` — `quotations`, `quotation_items` + RLS
10. `1788600000000-CreateSystemRole.ts` — `bizflow_system` role (`BYPASSRLS`, background jobs only)
11. `1788600000001-CreateAuditLogs.ts` — `audit_logs` + append-only DB trigger + RLS
12. `1788600000002-CreateInvoicing.ts` — `invoices`, `invoice_items`, `credit_notes`, `organization_settings.credit_note_number_next` + RLS
13. `1788600000003-CreatePayments.ts` — `payments` (`CHECK (amount > 0)`) + RLS

---

## 8. Authentication, Authorization & Tenant Isolation

- **Authentication:** Short-lived access JWT (15m) + refresh JWT (7d) with separate secrets (`backend/src/auth/auth.service.ts`), `bcryptjs` password hashing, `JwtAuthGuard` (`backend/src/common/guards/jwt-auth.guard.ts`), and automatic frontend `401` refresh (`frontend/src/lib/api.ts`).
- **Authorization (RBAC):** Static `MembershipRole` (`owner` / `admin` / `member`) → `Permission` map in `backend/src/common/permissions/permission.enum.ts` and `role-permissions.ts`, enforced via `@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)` + `@RequirePermission(...)`.
- **Two-Layer Tenant Isolation:**
  1. **Application layer:** `TenantContextMiddleware` opens one DB transaction per request stored in `AsyncLocalStorage` (`backend/src/common/tenant-context/tenant-context.store.ts`); `OrganizationContextGuard` validates membership before setting `app.current_org_id`; all tenant repositories extend `backend/src/common/database/tenant-scoped.repository.ts`.
  2. **Database layer:** Every tenant table has `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` keyed to `current_setting('app.current_org_id', true)`. App traffic runs as unprivileged `bizflow_app` (`DATABASE_URL`), migrations as `bizflow` (`MIGRATION_DATABASE_URL`), and cross-org scheduled jobs as `bizflow_system` (`SYSTEM_DATABASE_URL`).

---

## 9. Frontend Routes & Completed Screens

Defined in `frontend/src/App.tsx`:

- **Public:** `/` (`HomePage.tsx`), `/login`, `/register`, `/invitations/:id/accept`
- **Design Reference (Isolated):** `/design-guidelines` + 7 sub-routes (`components`, `dashboard`, `data-management`, `forms`, `detail-pages`, `responsive`, `dark-theme`) under `frontend/src/design-guidelines/`
- **Authenticated Workspace (`RequireAuth` + `AppLayout`):**
  - `/overview` — Operational Dashboard (`frontend/src/pages/OverviewPage.tsx`)
  - `/crm/leads`, `/crm/customers`, `/crm/customers/:id`
  - `/catalog`, `/tax-rules`
  - `/quotations`, `/quotations/new`, `/quotations/:id`
  - `/invoices`, `/invoices/new`, `/invoices/:id`
  - `/payments` (`frontend/src/pages/payments/PaymentsPage.tsx`)
  - `/team`, `/account`, `/organizations/new`

---

## 10. Current Design System & Reusable Components

- **Tokens & Theme:** `--bf-*` CSS custom properties in `frontend/src/index.css` (Light default + Dark `.dark`), Cobalt Blue `#2563EB` / `#3B82F6`, `Inter` + `JetBrains Mono`, persisted via `frontend/src/stores/theme-store.ts` and synced to Radix `<Theme appearance={mode} accentColor="blue" grayColor="slate" radius="medium">`.
- **Reusable Components (`frontend/src/components/` & `frontend/src/layout/`):**
  - `AppLayout.tsx` (collapsible sidebar + breadcrumbs + `⌘K` + `+ New` + theme switcher)
  - `AuthLayout.tsx`
  - `CommandPalette.tsx`
  - `DataTable.tsx` (TanStack Table with search, sorting, pagination, custom filter slot)
  - `LineItemTable.tsx` (shared by quotation & invoice builders)
  - `MetricStrip.tsx`, `PageHeader.tsx`, `StatusBadge.tsx`
  - `SlideOver.tsx`, `ConfirmDialog.tsx`
  - `OrgSwitcher.tsx`, `RequireAuth.tsx`, `BrandMark.tsx`, `Icons.tsx`

---

## 11. Tests Executed & Actual Results

All runs executed on commit `957fc23`:

- **Backend Unit Tests (`npm test`):** **19/19 files, 155/155 tests passed.**
- **Backend E2E Tests (`npm run test:e2e`):** **12/12 files, 105/105 tests passed** (`invoicing.e2e-spec.ts` had 1 flake during the full run because the live dev API's 20-second overdue cron swept a backdated test invoice mid-run; re-running `invoicing.e2e-spec.ts` passed **16/16**, and `payments.e2e-spec.ts` passed **3/3**).
- **Backend Build (`npm run build`):** Passed (`0` errors).
- **Frontend Unit/Component Tests (`npm test`):** **17/17 files, 49/49 tests passed.**
- **Frontend Lint (`npm run lint` / `oxlint`):** Passed (**0 errors**, 4 React Compiler compatibility warnings on TanStack Table / React Hook Form / `main.tsx`).
- **Frontend Production Build (`tsc -b && vite build`):** Passed (`0` errors).

---

## 12. Known Bugs & Technical Debt

1. **Dev Cron Interference with E2E Suite:** When the local dev API is running with `OVERDUE_CHECK_CRON='*/20 * * * * *'` against the same `bizflow` database, it can race with `invoicing.e2e-spec.ts`'s overdue-job test. Using a dedicated test DB (`bizflow_test`) or pausing the dev API during E2E runs eliminates this.
2. **Backend `tsconfig.json` vs `tsconfig.build.json`:** `npm run build` (`tsconfig.build.json`) compiles cleanly, but running `tsc --noEmit` directly against `tsconfig.json` (which includes `test/`) reports missing `supertest/types` resolution and a mock typing mismatch in a spec file.
3. **Frontend Test Coverage Gaps:** `PaymentsPage.tsx`, `OverviewPage.tsx`, `CustomerDetailPage.tsx`, `InvoiceDetailPage.tsx`, and `QuotationDetailPage.tsx` do not yet have dedicated Vitest component test files.
4. **Quotation Numbering Concurrency:** Unlike invoices (which use `SELECT ... FOR UPDATE` on `organization_settings.invoice_number_next`), quotations still use `MAX(number) + 1` (noted in `CLAUDE.md`).
5. **Frontend Bundle Size Warning:** Vite reports the main JS chunk is `796 kB` (`222 kB` gzipped); route-level `React.lazy` code-splitting (especially for `/design-guidelines`) is not yet configured.
6. **`OrgSwitcher` Uncontrolled→Controlled Warning:** `OrgSwitcher.test.tsx` emits a Radix Select console warning on initial undefined value transition.
7. **Stripe Gateway & Webhooks Pending:** Only `ManualPaymentProvider` is wired behind `PAYMENT_PROVIDER`.

---

## 13. Outstanding Tasks (Prioritized)

1. **Before Step 11:** Add live Stripe adapter + signed webhook handler (idempotent) to `payments`, add Vitest tests for `PaymentsPage` and `OverviewPage`, and add route-level code-splitting for `/design-guidelines`.
2. **Step 11 — Backend Dashboard & Reporting Aggregates:** Dedicated `reports` module with SQL aggregates, date-range filters, Redis caching, and real time-series charts.
3. **Step 12 — Expenses & Tasks:** `expenses`, `expense_categories`, `tasks` tables (with RLS) + modules + frontend screens.
4. **Step 13 — Notifications & Exportable Reports:** Event-driven `notifications` module + CSV report exports.
5. **Step 14 — Subscriptions:** Separate `subscriptions` billing domain (plans, trial, limits, upgrade/downgrade).
6. **Step 15 — Recurring Invoices & First Automations:** Scheduled recurring generation and reminder jobs.

---

## 14. Current Development Stage (Per `docs/roadmap/build-order.md`)

- **Completed:** **Steps 1 through 10 (Manual + Adapter Payments)** — the core revenue loop (`register → org → team → lead → customer → catalog/tax → quotation → invoice → partial/full payment → dashboard`) is operational end-to-end.
- **Next Official Stage:** **Step 10b / Step 11** — Stripe live payment provider + webhook handler (optional completion of Step 10 online payments) and **Step 11 — Backend Dashboard & Reporting Aggregation**.
