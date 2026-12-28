# BizFlow — Step 10c.1 Financial Integrity & Authorization Remediation Report

*Targeted remediation of the defects identified in [step-10c-final-verification-report.md](step-10c-final-verification-report.md). Code commit: `cd359d63d94197092648fff0e0268b90698dacec`. Step 11 has not been started.*

---

## 1. Executive Summary

All concrete defects and regression-test gaps identified in the Step 10c final technical verification have been remediated without altering the existing migration history, database schema, native Windows no-Docker workflow, or UI design system:

- **Concurrent refund protection:** `PaymentsService.refund()` now acquires a pessimistic write lock (`SELECT ... FOR UPDATE`) on the payment row via `PaymentsRepository.findByIdForUpdate()` and locks the parent invoice row before mutating status, writing the audit event, and reconciling the invoice inside the per-request transaction.
- **Post-refund invoice reconciliation:** Refunding a payment recalculates net paid (`COMPLETED` payments only) and updates `invoice.status` atomically (`paid -> partially_paid`, `paid/partially_paid -> sent` or `overdue` depending on `dueDate`), while preserving `VOID` invoices and forbidding `PAID -> VOID` / `PAID -> DRAFT`.
- **Organization settings authorization:** Added `Permission.ORGANIZATIONS_SETTINGS_MANAGE` (`Owner` and `Admin` only) and applied `PermissionGuard` + `@RequirePermission` on `PATCH /organizations/current/settings`. Ordinary `Member` users now receive `403 Forbidden`.
- **Payment idempotency hardening:** `PaymentsService.record()` now validates `invoiceId`, `amount`, and `method` on key replay and translates PostgreSQL unique-constraint violation `23505` (simultaneous same-key requests across different invoices) into a clean `400 BadRequestException` instead of HTTP `500`.
- **Code cleanup & regression tests:** Removed unused `QuotationsRepository.nextNumber()` and added 18 new unit + E2E tests covering all defect scenarios and edge cases.
- **Full QA suite:** **333/333 tests passing across 50 test files** (0 failures, 0 skips), `tsc --noEmit` = 0 errors, backend & frontend production builds pass.

---

## 2. Root Cause of Each Defect

| Defect | Root Cause |
|---|---|
| **1. Concurrent refund race** | `PaymentsService.refund()` previously called `this.findById(id)` (a plain `SELECT` with no row lock), allowing two simultaneous `POST /payments/:id/refund` requests to both observe `status === 'completed'`, both return `201`, and both write duplicate `payment.refunded` audit logs. |
| **2. Post-refund invoice status discrepancy** | `PaymentsService.refund()` updated `payment.status = 'refunded'` without invoking `InvoicesService.applyPaymentReconciliation()`, and `invoice-status.state-machine.ts` treated `PAID` as strictly terminal. As a result, `listForInvoice().remainingAmount` increased after a refund while `invoice.status` remained `paid` (permanently blocking replacement payments). |
| **3. Missing RBAC on `PATCH /organizations/current/settings`** | `OrganizationsController.updateCurrentOrganizationSettings()` applied `@UseGuards(JwtAuthGuard, OrganizationContextGuard)` without `PermissionGuard` or `@RequirePermission`, permitting `Member` users to modify org settings in violation of `CLAUDE.md` rule 4. |
| **4. Cross-invoice concurrent idempotency collision (`500`) & method check gap** | Simultaneous requests with the same `Idempotency-Key` targeting *different* invoices acquired locks on different invoice rows, bypassed `findByIdempotencyKey`, and collided on `UQ_payments_org_idempotency_key` (`23505`), bubbling up as HTTP `500`. Additionally, key-replay validation checked `invoiceId` and `amount` but omitted `method`. |
| **5. Dead code (`QuotationsRepository.nextNumber`)** | Legacy Step 8 `MAX(number)+1` helper was left behind after Step 10c migrated quotation numbering to `OrganizationSettingsRepository.reserveNextQuotationNumber()`. |

---

## 3. Files Modified and Migrations Added

**Migrations added:** None (existing migration history preserved unchanged; all required indexes, RLS policies, and sequences were already present).

**Modified files (15 files in `cd359d6`):**
1. `backend/src/payments/repositories/payments.repository.ts` — added `findByIdForUpdate(id)` (`pessimistic_write` + explicit `organizationId` scoping).
2. `backend/src/payments/payments.service.ts` — locked payment & invoice in `refund()`, added post-refund net-paid reconciliation, added `method` check on idempotency replay, and translated PG `23505` to `BadRequestException`.
3. `backend/src/invoicing/invoice-status.state-machine.ts` — enabled refund-reconciliation transitions (`PAID -> PARTIALLY_PAID | SENT | OVERDUE`, `PARTIALLY_PAID -> SENT`) while keeping `PAID -> VOID`, `PAID -> DRAFT`, and `VOID -> *` strictly forbidden.
4. `backend/src/invoicing/invoices.service.ts` — updated `applyPaymentReconciliation()` to compute `PAID` / `PARTIALLY_PAID` / `SENT` / `OVERDUE` from net paid amount and preserve `VOID`.
5. `backend/src/common/permissions/permission.enum.ts` — added `ORGANIZATIONS_SETTINGS_MANAGE`.
6. `backend/src/common/permissions/role-permissions.ts` — granted `ORGANIZATIONS_SETTINGS_MANAGE` to `ADMIN` (`OWNER` inherits all permissions; `MEMBER` excluded).
7. `backend/src/organizations/organizations.controller.ts` — added `PermissionGuard` + `@RequirePermission(Permission.ORGANIZATIONS_SETTINGS_MANAGE)` to `PATCH /organizations/current/settings`.
8. `backend/src/sales/quotations/repositories/quotations.repository.ts` — removed obsolete `nextNumber()`.
9. `backend/src/payments/payments.service.spec.ts` — expanded unit tests (6 -> 10 tests).
10. `backend/src/invoicing/invoice-status.state-machine.spec.ts` — updated transition matrix assertions (23 -> 28 tests).
11. `backend/src/common/permissions/role-permissions.spec.ts` — added `ORGANIZATIONS_SETTINGS_MANAGE` assertions for `MEMBER` and `ADMIN`.
12. `backend/test/payments.e2e-spec.ts` — added 4 E2E suites covering concurrent refunds, post-refund reconciliation, `VOID`/`PAID` rejection, and concurrent idempotency.
13. `backend/test/organizations.e2e-spec.ts` — added Owner/Admin/Member RBAC and cross-tenant isolation E2E test for `PATCH /organizations/current/settings`.
14. `backend/test/quotations.e2e-spec.ts` — added draft edit persistence and failed-creation sequence non-corruption E2E tests.
15. `backend/test/invoicing.e2e-spec.ts` — added draft edit persistence (`invoice.updated` audit log) and `invoiceNumberPrefix` propagation E2E tests.

---

## 4. Financial Reconciliation Logic

The current data model models **full payment refunds** (`PaymentStatus.COMPLETED` -> `PaymentStatus.REFUNDED`, preserving the existing contract without partial-refund schema changes). Net paid is computed strictly in integer minor units from `COMPLETED` payments:

```text
netPaid = SUM(amount) WHERE invoice_id = :invoiceId AND status = 'completed'
remainingAmount = MAX(0, invoice.totalAmount - netPaid)
```

Inside the single per-request database transaction (`TenantContextMiddleware`):
1. `PaymentsService.refund()` acquires `SELECT ... FOR UPDATE` on the payment row, rechecks `status === COMPLETED`, then acquires `SELECT ... FOR UPDATE` on the parent invoice row.
2. Marks the payment `REFUNDED` and writes a `payment.refunded` audit entry.
3. Recomputes `netPaid` across all payments for that invoice and calls `InvoicesService.applyPaymentReconciliation(invoiceId, netPaid, actorUserId)`:
   - If `invoice.status === VOID` -> returns unchanged (`VOID` is never reopened).
   - If `netPaid >= invoice.totalAmount` -> `PAID`.
   - Else if `netPaid > 0` -> `PARTIALLY_PAID`.
   - Else (`netPaid === 0`) -> `OVERDUE` if `invoice.dueDate < todayUtcIso`, otherwise `SENT`.
4. If the derived status differs from `invoice.status`, validates via `assertValidInvoiceTransition()`, updates `invoices.status`, and records an `invoice.status_changed` audit entry.
5. Any exception aborts the request transaction via `TenantTransactionExceptionFilter`, rolling back payment status, invoice status, and audit records atomically.

---

## 5. Authorization Changes

- Added `Permission.ORGANIZATIONS_SETTINGS_MANAGE = 'organizations.settings.manage'` following the `module.resource.action` naming convention in `permission.enum.ts`.
- Role mapping:
  - `Owner`: **Allowed** (all permissions)
  - `Admin`: **Allowed** (consistent with `sales.tax_rules.manage`, `sales.catalog_items.manage`, `invoicing.invoices.manage`, `payments.payments.refund`)
  - `Member`: **Denied (`403 Forbidden`)**
- Guard chain on `PATCH /organizations/current/settings`: `@UseGuards(JwtAuthGuard, OrganizationContextGuard, PermissionGuard)` + `@RequirePermission(Permission.ORGANIZATIONS_SETTINGS_MANAGE)`.
- Tenant isolation remains enforced by `OrganizationContextGuard`, `TenantScopedRepository`, and PostgreSQL `FORCE ROW LEVEL SECURITY` on `organization_settings`.

---

## 6. New Regression Tests and Results

All new tests passed on the first run:

- **Backend Unit (`payments.service.spec.ts`, `invoice-status.state-machine.spec.ts`, `role-permissions.spec.ts`):**
  - Rejects payment on `DRAFT`, `VOID`, and `PAID` invoices.
  - Rejects idempotency-key reuse when `method`, `amount`, or `invoiceId` differs.
  - Translates PG `23505` unique violation to `BadRequestException`.
  - Acquires `findByIdForUpdate` on payment and invoice during `refund()`, reconciles invoice, rejects double refund, and propagates transaction failure cleanly without calling reconciliation.
  - State machine allows `PAID -> PARTIALLY_PAID | SENT | OVERDUE` and `PARTIALLY_PAID -> SENT`, while rejecting `PAID -> VOID`, `PAID -> DRAFT`, and `VOID -> *`.
  - `ORGANIZATIONS_SETTINGS_MANAGE` granted to Owner/Admin and denied to Member.
- **Backend E2E (`bizflow_test`):**
  - `payments.e2e-spec.ts`:
    - Simultaneous same-key + same-invoice (`Promise.all`) -> `[201, 201]` returning identical payment ID.
    - Reusing key with different `method` or `amount` -> `400`.
    - Simultaneous same-key + different invoices (`Promise.all`) -> `[201, 400]` (never `500`).
    - Organization-scoped idempotency (Org B reuses Org A's key -> `201`).
    - Simultaneous double-refund (`Promise.all`) -> `[201, 400]`, sequential third refund -> `400`, **exactly 1** `payment.refunded` audit log entry.
    - Multi-payment settlement (`4000` + `6000` -> `paid`), payment against `paid` rejected (`400`), refund `6000` -> `partially_paid` (`paid=4000`, `remaining=6000`), refund `4000` -> `sent` (`paid=0`, `remaining=10000`), replacement payment `10000` -> `paid`.
    - Payment against `VOID` invoice rejected (`400`); refunding prior partial payment preserves `VOID` status.
  - `organizations.e2e-spec.ts`:
    - `PATCH /organizations/current/settings`: Member -> `403`, Admin -> `200`, cross-tenant `X-Organization-Id` -> `403`.
  - `quotations.e2e-spec.ts`:
    - Draft `PATCH /sales/quotations/:id` persists updated notes/items/totals.
    - Failed creation (currency mismatch) does not advance or corrupt `quotation_number_next` (next valid quotation receives `#1`).
  - `invoicing.e2e-spec.ts`:
    - Draft `PATCH /invoicing/invoices/:id` persists updated due date/notes/items/totals and writes `invoice.updated` audit log.
    - Updated `invoiceNumberPrefix` applies to subsequent invoices while preserving historical invoice snapshots.

---

## 7. Full Test and Build Results

| Check | Exact Command | Status | Exact Result | Warnings / Notes |
|---|---|---|---|---|
| **Backend unit tests** | `cd backend; npm test` | **PASS** | **19/19 files, 165/165 passed** (0 failed, 0 skipped) | Vite deprecation notice for `vite-tsconfig-paths` |
| **Backend E2E tests** | `cd backend; npm run test:e2e` (against `bizflow_test`) | **PASS** | **12/12 files, 116/116 passed** (0 failed, 0 skipped) | Same `vite-tsconfig-paths` notice |
| **Backend TypeScript** | `cd backend; npx tsc --noEmit -p tsconfig.json` | **PASS** | **0 errors** | None |
| **Backend build** | `cd backend; npm run build` | **PASS** | Exit `0` | None |
| **Frontend unit tests** | `cd frontend; npm test` | **PASS** | **19/19 files, 52/52 passed** (0 failed, 0 skipped) | None |
| **Frontend lint** | `cd frontend; npm run lint` (`oxlint`) | **PASS** | **0 errors** | 5 pre-existing React Compiler / hook warnings |
| **Frontend build** | `cd frontend; npm run build` (`tsc -b && vite build`) | **PASS** | Exit `0` (`index` chunk `436.83 kB` / `133.72 kB` gzip) | 0 Vite chunk-size warnings |
| **Combined total** | — | **PASS** | **50/50 files, 333/333 tests passed** | 0 failures, 0 skips |

---

## 8. Organization Settings Behavior, Remaining Risks & Limitations

- **`invoiceNumberPrefix`:** Fully wired into `InvoicesService.create()` and `convertFromQuotation()`, snapshotted onto each new invoice without mutating historical invoices (verified by E2E test).
- **`dateFormat` (Documented Limitation):** Persisted in `organization_settings` (`DD/MM/YYYY`, `MM/DD/YYYY`, `YYYY-MM-DD`) as a workspace display preference. Invoice/quotation PDF builders and table cells currently render ISO `YYYY-MM-DD` dates; wiring locale date formatting into UI/PDFs is deferred so existing document snapshots and PDF assertions remain consistent.
- **`taxInclusivePricing` (Documented Limitation):** Persisted in `organization_settings` as a default preference flag. Per `docs/architecture/tax-engine.md`, tax inclusivity is governed exclusively by each `tax_rules.is_inclusive` record and snapshotted onto line items at creation time (`taxIsInclusive`). We intentionally did **not** override `tax_rules.is_inclusive` with the org-level flag to avoid inconsistent tax calculations or retroactive changes.
- **Partial Refunds:** Current `payments` schema models full-payment refunds (`COMPLETED -> REFUNDED`). Partial refunds would require a dedicated `payment_refunds` table in a future step.
- **Live Online Payment Webhooks:** `ManualPaymentProvider` is active; Stripe adapter / webhook signature verification remains future work.

---

## 9. Git Commit Hash and Repository Status

- **Code & test remediation commit:** `cd359d63d94197092648fff0e0268b90698dacec` (`fix(step-10c.1): lock refunds, reconcile invoice status, guard org settings RBAC, harden idempotency`)
- **Branch:** `main` (pushed to `origin/main`; backup branch `pre-step-10c` preserved untouched at `957fc23d257a94b089ee4edb49c50ce9d1f2a264`)
- **Working tree:** Clean after committing this report and `step-10c-final-verification-report.md`.
- **Next step:** Stopped here — waiting for independent technical approval before beginning Step 11.
