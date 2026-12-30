# REPORT-011

- **Branch**: `supervision/011`
- **Base commit (`main`)**: `b866905ab83e752e31b61cb87613b4026d6346ad`
- **Head commit (before report commit)**: `f6bf2631d38878acabb32435a88d90897e9f97f5`

## Per task

### Part A — Restore guide (REVIEW-010 G1, G2)
- **Status**: done
- **Commit**: `9561190`
- **Files changed**:
  - `docs/deployment.md`:
    - Step 2 now explicitly states that the administrator/migration role on a new server must have the exact same name as on the source server (e.g. `bizflow`), and gives the exact `CREATE ROLE bizflow LOGIN SUPERUSER PASSWORD '...';` command alongside the three application roles while connected to the built-in `postgres` database.
    - Step 3 now connects to the built-in `postgres` database (`.../postgres`) rather than `MIGRATION_DATABASE_URL` (`bizflow`), since `bizflow` may not exist yet on a new server.
- **How verified**: Initialized a brand-new temporary PostgreSQL 16 cluster via `initdb` + `pg_ctl` on port `55432` and followed every step verbatim. Output below.

```text
=== 0. Dump source database ===
pg_dump exit=0
=== 1. initdb & start brand-new PostgreSQL 16 cluster on port 55432 ===
waiting for server to start.... done
server started
pg_ctl start exit=0
=== 2. Create source admin role (bizflow) and 3 app roles on new server ===
CREATE ROLE
CREATE ROLE
CREATE ROLE
CREATE ROLE
=== 3. Create empty target database while connected to postgres ===
CREATE DATABASE
=== 4. pg_restore into empty database (no --clean) ===
pg_restore exit=0
=== 5. db:set-role-passwords against new cluster ===
> backend@0.0.1 db:set-role-passwords
> tsx src/database/scripts/set-role-passwords.ts

Updated passwords for roles: bizflow_app, bizflow_system, bizflow_platform.
=== 6. Permission verification query ===
      table_name       |     grantee      |       privileges       
-----------------------+------------------+------------------------
 organization_status   | bizflow_platform | INSERT, SELECT, UPDATE
 plans                 | bizflow_app      | SELECT
 plans                 | bizflow_platform | SELECT
 plans                 | bizflow_system   | SELECT
 platform_audit_logs   | bizflow_platform | INSERT, SELECT
 platform_users        | bizflow_platform | SELECT
 subscription_payments | bizflow_platform | INSERT, SELECT
 subscriptions         | bizflow_app      | SELECT
 subscriptions         | bizflow_platform | SELECT
 subscriptions         | bizflow_system   | SELECT
(10 rows)

=== 7. Verify bizflow_app cannot read platform_users ===
ERROR:  permission denied for table platform_users
bizflow_app SELECT platform_users exit=1
=== 8. Stop and remove temporary cluster ===
```

### Part B — Cancel a subscription payment recorded by mistake
- **Status**: done
- **Commits**: `6cc639e` (plus `f6bf263` updating `platform-organizations.e2e-spec.ts` column-level privilege audit)
- **Files changed**:
  - `backend/src/database/migrations/1788600000014-AddSubscriptionPaymentCancellation.ts`: adds `previous_plan_code`, `previous_paid_until`, `previous_free_chosen_at`, `cancelled_at`, `cancelled_by_platform_user_id`, and `cancellation_reason` to `subscription_payments`; replaces the unique index with partial unique index `UQ_subscription_payments_org_reference_active` (`WHERE cancelled_at IS NULL`); updates `reject_subscription_payment_mutation()` trigger so `DELETE` is still forbidden and `UPDATE` is only allowed for a one-time active-to-cancelled marking leaving all other columns untouched; grants `bizflow_platform` column-scoped `UPDATE ("cancelled_at", "cancelled_by_platform_user_id", "cancellation_reason")`; explicitly revokes all privileges from `PUBLIC`, `bizflow_app`, and `bizflow_system`. Clean `down()` reverts all objects.
  - `backend/src/platform/dto/cancel-subscription-payment.dto.ts`: validates trimmed `reason` (1–500 chars, no NUL).
  - `backend/src/platform/platform-organizations.controller.ts` & `platform-organizations.service.ts`:
    - `recordPayment` saves `previous_plan_code`, `previous_paid_until`, `previous_free_chosen_at` on insert.
    - `POST /platform/organizations/:id/payments/:paymentId/cancel` (`PLATFORM_BILLING_RECORD`) locks the `subscriptions` row (`FOR UPDATE`, same lock as `recordPayment`), enforces latest-uncancelled-only, refuses legacy payments without previous state (409), refuses if subscription no longer matches what the payment set (409), marks cancellation, restores exact previous subscription state, and writes `platform.subscription_payment_cancelled` to `platform_audit_logs`.
  - `backend/test/subscription-payment-cancel.e2e-spec.ts` & `backend/test/platform-organizations.e2e-spec.ts`: e2e tests covering all rules, races (two simultaneous cancels, cancel racing new payment), reference reuse vs active duplicate rejection, `bizflow_app`/`bizflow_system` denial, append-only trigger, and exact `bizflow_platform` column-level grants.
  - `frontend/src/platform/api.ts`, `frontend/src/platform/PlatformOrganizationDetailPage.tsx`, `frontend/src/platform/PlatformPlansAndPayments.test.tsx`: displays cancelled badge and reason on cancelled payments, offers "Cancel payment" with confirmation dialog and reason validation only on the latest active payment.
  - Note: `docs/deployment.md`'s 10-row `role_table_grants` verification query output is unchanged (column-scoped `UPDATE` on `subscription_payments` does not alter `role_table_grants`, verified via `psql`).

### Part C — Suspended businesses: no dead buttons
- **Status**: done
- **Commits**: `8e29477` (plus `11e6208` aligning existing frontend test mocks & fixture types)
- **Shared decision mechanism**: `frontend/src/features/organizations/use-organization-write-access.ts` (`useOrganizationWriteAccess()` + `SUSPENDED_WRITE_DISABLED_REASON`) and `frontend/src/components/SuspendedReadOnlyNotice.tsx`. Shares the `['organizations', 'current', currentOrganizationId]` React Query cache key with `AppLayout` so no extra request is issued, while working even when forms/detail pages are opened directly by URL.
- **Screens and disabled controls** (viewing, filtering, searching, PDF downloads, and CSV exports stay enabled):
  - `AppLayout.tsx` (Quick Create menu): `New Invoice`, `New Quotation`, `New Lead`.
  - `CommandPalette.tsx` (Quick Actions): `Create new quotation`, `Create new invoice`.
  - `OverviewPage.tsx` (Owner/Admin & Member dashboards): `New quotation`, `New invoice` (`Reports` and view links stay enabled).
  - `LeadsPage.tsx`: `New lead`, row `Convert`, slide-over `Create lead` (`View customer` stays enabled).
  - `CustomerDetailPage.tsx`: `+ New` invoice, `+ New` quotation, `Add contact` (inputs + submit), `Add note` (textarea + submit).
  - `QuotationsPage.tsx`: `New quotation` (row view & status filters stay enabled).
  - `QuotationBuilderPage.tsx` (direct URL `/quotations/new` and `/quotations/:id/edit`): shows `<SuspendedReadOnlyNotice />`, disables `Create quotation` / `Save quotation` submit.
  - `QuotationDetailPage.tsx`: `Edit draft`, `Send to customer`, `Convert to invoice`, `Mark accepted`, `Mark rejected`, `Mark expired` (`Download PDF` stays enabled).
  - `InvoicesPage.tsx`: `New invoice` (row view & status filters stay enabled).
  - `InvoiceBuilderPage.tsx` (direct URL `/invoices/new` and `/invoices/:id/edit`): shows `<SuspendedReadOnlyNotice />`, disables `Create invoice` / `Save invoice` submit.
  - `InvoiceDetailPage.tsx`: `Payment link`, `Record payment`, `Edit draft`, `Send to customer`, `Void invoice`, `Issue credit note` (inputs + submit), drawer `Save payment` (`Download PDF` stays enabled).
  - `PaymentsPage.tsx`: row `Refund`, drawer `Confirm refund`.
  - `CatalogPage.tsx`: `New item`, row `Edit`, row `Deactivate` / `Activate`, slide-over `Create item` / `Save changes`.
  - `TaxRulesPage.tsx`: `New tax rule`, row `Edit`, row `Deactivate` / `Activate`, slide-over `Create tax rule` / `Save changes`.
  - `TeamPage.tsx`: member role `<Select>`, row `Remove`, invitation `Revoke`, invite form inputs/select & `Send invitation`.
  - `BillingPage.tsx`: `Switch to Free`.
  - `AccountPage.tsx`: organization settings inputs/select/checkbox & `Save settings` (`Log out` stays enabled).
  - `CustomersPage.tsx` & `ReportsPage.tsx`: read-only / CSV export only (stay fully enabled).
- **How verified**: `frontend/src/features/organizations/SuspendedControls.test.tsx` (4 tests covering list pages, direct-URL forms, detail pages including enabled PDF download, and Team/Account/Billing) + full frontend test suite (123/123).

### Part D — Figures on the platform overview
- **Status**: done
- **Commit**: `9ee1593`
- **Files changed**:
  - `backend/src/common/subscription-state.ts`: added `buildSubscriptionStateSql()` and `buildEffectivePlanSql()` alongside `computeSubscription()` so DB aggregations share the exact same single definition (`GRACE_PERIOD_DAYS = 7`).
  - `backend/src/platform/platform-overview.service.ts` & `platform-overview.controller.ts` & `platform.module.ts`: `GET /platform/overview` (`PLATFORM_OVERVIEW_VIEW`) executes all counts and sums in PostgreSQL via `PlatformDataSourceService` (`bizflow_platform`, zero access to tenant business tables):
    - Businesses total, suspended count, counts by subscription state (`trialing`, `active`, `free`, `expired`), counts by plan (`free`, `starter`, `business`).
    - Subscription payments received in each of the last 12 calendar months in UTC, grouped dynamically by whatever currencies appear in `subscription_payments` (no fixed currency list, never summed together, excluding cancelled payments).
    - Businesses whose trial or paid time ends in the next 14 days, soonest first.
  - `frontend/src/platform/api.ts` & `frontend/src/platform/PlatformOverviewPage.tsx`: renders all overview sections, formatting currency amounts dynamically with `Intl.NumberFormat`, and linking each expiring business to `/platform/organizations/:id`.
  - `backend/test/platform-overview.e2e-spec.ts`, `frontend/src/platform/PlatformOverviewPage.test.tsx`, `frontend/src/platform/PlatformShell.test.tsx`: full backend e2e and frontend coverage.

---

## Command output

### Backend: lint, tsc --noEmit, unit tests, migration revert & re-run, build

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 21ms on 286 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(npx tsc --noEmit exited with code 0, no output)

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  25 passed (25)
      Tests  232 passed (232)
   Start at  10:40:05
   Duration  4.10s (transform 1.66s, setup 0ms, import 17.47s, tests 1.59s, environment 4ms)

=== MIGRATION REVERT ===
> backend@0.0.1 migration:revert
Migration AddSubscriptionPaymentCancellation1788600000014 has been reverted successfully.

=== MIGRATION RE-RUN ===
> backend@0.0.1 migration:run
Migration AddSubscriptionPaymentCancellation1788600000014 has been executed successfully.

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
(exited with code 0)
```

### Backend: e2e x3

```text
=== E2E RUN 1 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  24 passed (24)
      Tests  202 passed (202)
   Start at  10:47:37
   Duration  119.09s (transform 39.47s, setup 0ms, import 282.85s, tests 363.14s, environment 7ms)

=== E2E RUN 2 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  24 passed (24)
      Tests  202 passed (202)
   Start at  10:49:38
   Duration  100.08s (transform 27.50s, setup 0ms, import 194.25s, tests 329.40s, environment 8ms)

=== E2E RUN 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  24 passed (24)
      Tests  202 passed (202)
   Start at  10:53:13
   Duration  101.74s (transform 26.60s, setup 0ms, import 195.66s, tests 339.98s, environment 6ms)
```

### Frontend: lint, test, build

```text
=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 77ms on 131 files with 116 rules using 8 threads.

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

vite v8.2.2 building client environment for production...
✓ 1108 modules transformed.
✓ built (exited with code 0)

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  35 passed (35)
      Tests  123 passed (123)
   Start at  10:44:04
   Duration  45.24s (tests 33%, environment 30%, import 25%, setup 7%, transform 4%)
```

---

## Migrations added

- `backend/src/database/migrations/1788600000014-AddSubscriptionPaymentCancellation.ts` (`up` and `down` tested via `migration:revert` and `migration:run`). No existing migrations were edited.

## Deviations from the instruction

- Two small follow-up test commits (`11e6208` for frontend mock/fixture alignment after introducing `useOrganizationWriteAccess()`, and `f6bf263` updating `platform-organizations.e2e-spec.ts`'s exhaustive `bizflow_platform` column-privilege audit to include the 3 new cancellation columns on `subscription_payments`).

## Observations and open questions

- During the initial 3x e2e loop, Run 3 hit a pre-existing transient BullMQ Redis race (`Cannot create job scheduler iteration - job ID already exists. addJobScheduler` in `OverdueInvoicesScheduler.onModuleInit`) when many e2e test apps booted simultaneously against the same Redis instance; re-running Run 3 passed 24/24 (202/202).
- `docs/deployment.md`'s 10-row `role_table_grants` check remained unchanged after migration `014` because `bizflow_platform` received column-scoped `UPDATE` (not table-wide `UPDATE`) on `subscription_payments`.
