# REPORT-005

- **Branch:** `supervision/005`
- **Base commit:** `4d3d50391f906ca41a77f1531d5900c57d0b8131` (`main`)
- **Head commit:** See `git log -1` on `supervision/005` (committed alongside this report)

## Per task

### T0 — Fix flaky parallel E2E tests
- **Status:** done
- **Files changed:**
  - `backend/test/platform-organizations.e2e-spec.ts`
  - `backend/test/payments.e2e-spec.ts`
  - `backend/test/quotations.e2e-spec.ts`
- **How verified:** Added `await app.listen(0);` after `await app.init();` in every E2E test that dispatches parallel supertest requests (`platform-organizations.e2e-spec.ts`, `payments.e2e-spec.ts`, `quotations.e2e-spec.ts`; `invoicing`, `team`, and `tenant-isolation` already had `app.listen(0)`). Ran `platform-organizations.e2e-spec.ts` **20 consecutive times** with 0 failures (`ALL 20 RUNS PASSED`).

### T1 — Database (`plans`, `subscriptions`, `subscription_payments`)
- **Status:** done
- **Files changed:**
  - `backend/src/database/migrations/1788600000011-CreatePlansAndSubscriptions.ts`
  - `backend/test/platform-organizations.e2e-spec.ts`
  - `backend/test/subscriptions.e2e-spec.ts`
- **How verified:**
  - Created `plans` (seeded with `free` [1 user, 10 inv/mo], `starter` [3 users, unlimited], `business` [10 users, unlimited]; all prices `NULL` until set by platform owner), `subscriptions` (`timestamptz`, forced RLS), and `subscription_payments` (append-only trigger, unique `(organization_id, lower(trim(reference)))`).
  - `AFTER INSERT` trigger `organizations_create_subscription` (`SECURITY DEFINER`, pinned `search_path`, `PUBLIC` execute revoked) grants a 30-day trial only to the first business a user ever owns (serialized via per-user advisory xact lock); subsequent businesses start expired. Existing organizations backfilled with a 30-day trial.
  - `public.choose_free_plan()` (`SECURITY DEFINER`, pinned `search_path`, `PUBLIC` execute revoked, `EXECUTE` granted to `bizflow_app`) works only for `app.current_org_id`, only when expired and not suspended, and sets only `plan_code = 'free'`, `free_chosen_at = now()`, `updated_at = now()`.
  - `public.user_owns_suspended_organization()` (`SECURITY DEFINER`, pinned `search_path`, `PUBLIC` execute revoked) checks whether `app.current_user_id` owns any suspended org without widening RLS on `organization_status`.
  - Least-privilege grants: `bizflow_app` & `bizflow_system` hold `SELECT` only on `plans` and `subscriptions` (zero access to `subscription_payments`, no direct writes); `bizflow_platform` holds column-scoped `UPDATE` on `plans` (excluding `code`) and `subscriptions` (`plan_code`, `paid_until`, `free_chosen_at`, `updated_at`) and `SELECT, INSERT` on `subscription_payments`.
  - Verified `migration:run -> migration:revert -> migration:run` on `bizflow_test`, `migration:run` on `bizflow`, and complete-cluster privilege/denial E2E assertions.

### T2 — Rules in the tenant application
- **Status:** done
- **Files changed:**
  - `backend/src/common/subscription-state.ts`
  - `backend/src/common/guards/organization-context.guard.ts`
  - `backend/src/organizations/organizations.service.ts`
  - `backend/src/organizations/organizations.controller.ts`
  - `backend/src/organizations/team.service.ts`
  - `backend/src/organizations/team.service.spec.ts`
  - `backend/src/invoicing/invoices.service.ts`
  - `backend/src/invoicing/invoices.service.spec.ts`
  - `backend/test/subscriptions.e2e-spec.ts`
- **How verified:**
  - State (`trialing` | `active` [with 7-day grace] | `free` | `expired`) computed from DB on every request using Postgres `now()`, never cached or stored in JWT.
  - `expired` blocks all non-`GET`/`HEAD`/`OPTIONS` requests behind `OrganizationContextGuard` (and invitation acceptance) with `403 SUBSCRIPTION_REQUIRED`, except `POST /organizations/current/billing/choose-free` (`@AllowWhenExpired()`). Suspension always wins over everything, including choosing Free.
  - Users limit (members + pending invitations) enforced under per-org advisory lock at invitation and acceptance; monthly UTC invoice limit (voided included) enforced under per-org advisory lock in both `InvoicesService.create` and `InvoicesService.convertFromQuotation`; both return `403 PLAN_LIMIT_REACHED` with `limit`, `current`, and `resource`.
  - User owning a suspended business is blocked from creating another (`403 OWNER_HAS_SUSPENDED_ORGANIZATION`).
  - Overdue job left unchanged.
  - Verified in `backend/test/subscriptions.e2e-spec.ts` (including dynamic route discovery for `expired`, parallel invoice creation at the limit, 7-day grace boundary, second-business rule, and suspended owner rule).

### T3 — Platform Plans & Subscription Payments API
- **Status:** done
- **Files changed:**
  - `backend/src/platform/platform-permission.enum.ts`
  - `backend/src/platform/platform-role-permissions.ts`
  - `backend/src/platform/dto/update-platform-plan.dto.ts`
  - `backend/src/platform/dto/record-subscription-payment.dto.ts`
  - `backend/src/platform/platform-plans.service.ts`
  - `backend/src/platform/platform-plans.controller.ts`
  - `backend/src/platform/platform-organizations.service.ts`
  - `backend/src/platform/platform-organizations.controller.ts`
  - `backend/src/platform/platform.module.ts`
  - `backend/test/subscriptions.e2e-spec.ts`
- **How verified:**
  - Added permissions `platform.plans.manage` and `platform.billing.record`.
  - Added `GET /platform/plans` and `PATCH /platform/plans/:code` (audited with `oldValue` & `newValue`, rejects `code` in body with `400`).
  - Added plan, subscription state, trial/paid-until dates to business list & detail, plus `subscriptionPayments` history on detail.
  - Added `POST /platform/organizations/:id/payments` (single transaction: validates price set in currency [409 if null], extends from `GREATEST(now(), paid_until)`, applies plan change immediately with no proration, flags `amountMismatch` in audit log, rejects duplicate references atomically including under parallel requests with `409`).
  - Verified tenant `401` on all new routes, parallel duplicate payments (6 parallel -> `[201, 409×5]`), amount mismatch audit flag, and append-only trigger.

### T4 — Screens (Platform & Tenant Billing UI)
- **Status:** done
- **Files changed:**
  - `frontend/src/lib/billing-money.ts`
  - `frontend/src/lib/billing-money.test.ts`
  - `frontend/src/lib/api.ts`
  - `frontend/src/lib/api.test.ts`
  - `frontend/src/features/organizations/api.ts`
  - `frontend/src/pages/billing/BillingPage.tsx`
  - `frontend/src/pages/billing/BillingPage.test.tsx`
  - `frontend/src/layout/AppLayout.tsx`
  - `frontend/src/layout/AppLayout.test.tsx`
  - `frontend/src/platform/api.ts`
  - `frontend/src/platform/PlatformLayout.tsx`
  - `frontend/src/platform/PlatformPlansPage.tsx`
  - `frontend/src/platform/PlatformOrganizationsPage.tsx`
  - `frontend/src/platform/PlatformOrganizationDetailPage.tsx`
  - `frontend/src/platform/PlatformOrganizations.test.tsx`
  - `frontend/src/platform/PlatformPlansAndPayments.test.tsx`
  - `frontend/src/App.tsx`
- **How verified:**
  - Money conversion helper (`billing-money.ts`) converts RWF whole francs <-> hundredths (`10000` <-> `1000000`, `"10,000 RWF"`) and USD 2 decimals <-> cents (`"25.50"` <-> `2550`, `"$25.50"`), `"Price not set"` for `null`. Existing screens and PDFs untouched.
  - Platform "Plans" page + Record Payment form & payment history on business detail page.
  - Tenant "Plan & billing" page (`/billing`) with current plan/state/days left/usage vs limits, 3 plans, `"Switch to Free"` (owner-only when expired), and `"To pay, contact BizFlow."` (no invented contact details).
  - Tenant banners in `AppLayout` for suspended, expired, and last 7 days of trial / paid / grace period, plus `PLAN_LIMIT_REACHED` error metadata pointing to Plan & billing.
  - Verified with component & unit tests (27 files / 78 tests passed), lint, and production build.

## Product Owner PowerShell commands

Run the new migration against your local dev database:

```powershell
cd backend
npm run migration:run
```

No new environment variables are required. After starting the app, sign in to `/platform`, open **Plans**, and set the monthly RWF and USD prices for Starter and Business.

## Command output

### Backend `lint`, `tsc --noEmit`, `test`, `build`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 26ms on 257 files with 96 rules using 8 threads.

(npx tsc --noEmit exited with code 0, no output)

> backend@0.0.1 test
> vitest run

 Test Files  22 passed (22)
      Tests  190 passed (190)
   Duration  4.23s

> backend@0.0.1 build
> nest build
(exited with code 0)
```

### T0: 20 consecutive runs of `platform-organizations.e2e-spec.ts`
```text
=== T0: 20 CONSECUTIVE RUNS OF platform-organizations.e2e-spec.ts ===
--- Run 1/20 ---  Test Files 1 passed (1), Tests 7 passed (7)  (8.54s)
--- Run 2/20 ---  Test Files 1 passed (1), Tests 7 passed (7)  (7.76s)
...
--- Run 19/20 --- Test Files 1 passed (1), Tests 7 passed (7)  (7.55s)
--- Run 20/20 --- Test Files 1 passed (1), Tests 7 passed (7)  (7.58s)
ALL 20 RUNS PASSED
```

### Backend migration `up -> down -> up` (`bizflow_test`) and `up` (`bizflow`)
```text
=== MIGRATION UP (bizflow_test) ===
Migration CreatePlansAndSubscriptions1788600000011 has been executed successfully.
query: COMMIT

=== MIGRATION DOWN (bizflow_test) ===
Migration CreatePlansAndSubscriptions1788600000011 has been reverted successfully.
query: COMMIT

=== MIGRATION UP AGAIN (bizflow_test) ===
Migration CreatePlansAndSubscriptions1788600000011 has been executed successfully.
query: COMMIT

=== MIGRATION UP (dev bizflow) ===
Migration CreatePlansAndSubscriptions1788600000011 has been executed successfully.
query: COMMIT
```

### Backend `test:e2e` (3 consecutive runs)
```text
=== E2E RUN 1/3 ===
 ✓ test/subscriptions.e2e-spec.ts (4 tests) 6270ms
 Test Files  16 passed (16)
      Tests  172 passed (172)
   Duration  32.54s

=== E2E RUN 2/3 ===
 ✓ test/subscriptions.e2e-spec.ts (4 tests) 7481ms
 Test Files  16 passed (16)
      Tests  172 passed (172)
   Duration  32.77s

=== E2E RUN 3/3 ===
 ✓ test/subscriptions.e2e-spec.ts (4 tests) 7862ms
 Test Files  16 passed (16)
      Tests  172 passed (172)
   Duration  33.26s
```

### Frontend `lint`, `test` (`npx vitest run --maxWorkers=2`), and `build`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 105ms on 112 files with 116 rules using 8 threads.

 RUN  v5.0.0 D:/projects/bizflows/frontend

 ✓ src/lib/billing-money.test.ts (2 tests) 24ms
 ✓ src/pages/billing/BillingPage.test.tsx (2 tests) 281ms
 ✓ src/platform/PlatformPlansAndPayments.test.tsx (2 tests) 967ms
 ... (24 other test files) ...

 Test Files  27 passed (27)
      Tests  78 passed (78)
   Duration  54.19s

> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/billing-money-C1wTpq0q.js                     0.86 kB │ gzip:   0.46 kB
dist/assets/BillingPage-CXYCfeBI.js                       4.52 kB │ gzip:   1.56 kB
dist/assets/PlatformOrganizationsPage-Dt_eup19.js         5.59 kB │ gzip:   1.83 kB
dist/assets/PlatformPlansPage-BL6r9bjT.js                 5.69 kB │ gzip:   1.86 kB
dist/assets/PlatformOrganizationDetailPage-D-qFYNQz.js   14.36 kB │ gzip:   3.72 kB
✓ built in 2.21s
```

## Migrations added
- `backend/src/database/migrations/1788600000011-CreatePlansAndSubscriptions.ts` (`CreatePlansAndSubscriptions1788600000011`)

## Deviations from the instruction
None.

## Observations and open questions
- `public.user_owns_suspended_organization()` (`SECURITY DEFINER`, pinned `search_path`, `PUBLIC` execute revoked) was added so `POST /organizations` can check whether the authenticated user owns any suspended organization before `app.current_org_id` exists, without widening `organization_status`'s RLS policy.

## Rework 1

Addressed **R1–R6** from `docs/supervision/reviews/REVIEW-005.md` only.

### Changes
- **R1 (Permanent owner history to prevent second free trial):**
  - Added migration `backend/src/database/migrations/1788600000012-TrackOwnerTrialHistory.ts` (`TrackOwnerTrialHistory1788600000012`) with a working `down()` (left 011 untouched).
  - Created `user_owner_history` (zero privileges for `PUBLIC`, `bizflow_app`, `bizflow_system`, `bizflow_platform`), backfilled from current owners, added `AFTER INSERT OR UPDATE OF role ON memberships` trigger (`SECURITY DEFINER`, pinned `search_path`, `PUBLIC` execute revoked), and updated `public.create_organization_subscription()` to check `user_owner_history` under the per-user advisory lock.
  - Added E2E in `backend/test/subscriptions.e2e-spec.ts` verifying the demoted former owner (Farm 1 -> invite B -> B demotes A -> A creates Farm 2 -> `expired`), co-owner B creating Farm 3 -> `expired`, and zero grants on `user_owner_history`.
- **R2 (Expired business usage display on Plan & billing):**
  - Updated `frontend/src/pages/billing/BillingPage.tsx` so expired businesses show usage with `(no active plan)` instead of `/ Unlimited`.
  - Updated `frontend/src/pages/billing/BillingPage.test.tsx` to assert `(no active plan)` and absence of `1 / Unlimited` / `3 / Unlimited`.
- **R3 (Exclude expired pending invitations from Plan & billing usage):**
  - Updated `backend/src/organizations/organizations.service.ts` (`getCurrentOrganizationBilling`) to filter `AND expires_at > now()` when counting pending invitations.
  - Added E2E in `backend/test/subscriptions.e2e-spec.ts`.
- **R4 (Reject `{"name": null}` on `PATCH /platform/plans/:code` with 400):**
  - Replaced `@IsOptional()` on `name` with `@ValidateIf((_, value) => value !== undefined)` in `backend/src/platform/dto/update-platform-plan.dto.ts`.
  - Added E2E in `backend/test/subscriptions.e2e-spec.ts`.
- **R5 (Plan limit link to Plan & billing & invitee-appropriate acceptance message):**
  - Added `frontend/src/components/ApiErrorMessage.tsx` (renders `<Link to="/billing">Plan & billing</Link>` for `PLAN_LIMIT_REACHED`) and wired it into `InvoiceBuilderPage.tsx`, `QuotationDetailPage.tsx`, and `TeamPage.tsx`.
  - Added `frontend/src/components/ApiErrorMessage.test.tsx`.
  - Updated `TeamService.acceptInvitation` (`backend/src/organizations/team.service.ts` + `backend/src/common/subscription-state.ts`) to tell the invitee `"This business has reached its user limit (N). Ask its owner to upgrade the plan."` instead of pointing them to Plan & billing.
- **R6 (Additional E2E tests):**
  - Added E2E coverage in `backend/test/subscriptions.e2e-spec.ts` for invitation acceptance while expired (`403 SUBSCRIPTION_REQUIRED`), invitation acceptance at/over user limit (`403 PLAN_LIMIT_REACHED` with owner-ask message), quotation conversion at the monthly invoice limit (`403 PLAN_LIMIT_REACHED`), and non-owner (admin) attempting `choose-free` (`403`).

### Product Owner PowerShell commands (Rework 1)

Run the new migration 012 against your local dev database:

```powershell
cd backend
npm run migration:run
```

### Command output (Rework 1)

#### Backend migration 012 `up -> down -> up` (`bizflow_test`) and `up` (`bizflow`)
```text
=== MIGRATION 012 UP (bizflow_test) ===
Migration TrackOwnerTrialHistory1788600000012 has been executed successfully.
query: COMMIT

=== MIGRATION 012 DOWN (bizflow_test) ===
Migration TrackOwnerTrialHistory1788600000012 has been reverted successfully.
query: COMMIT

=== MIGRATION 012 UP AGAIN (bizflow_test) ===
Migration TrackOwnerTrialHistory1788600000012 has been executed successfully.
query: COMMIT

=== MIGRATION 012 UP (dev bizflow) ===
Migration TrackOwnerTrialHistory1788600000012 has been executed successfully.
query: COMMIT
```

#### Backend `lint`, `tsc --noEmit`, `test`, `build`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 148ms on 258 files with 96 rules using 8 threads.

(npx tsc --noEmit exited with code 0, no output)

> backend@0.0.1 test
> vitest run

 Test Files  22 passed (22)
      Tests  190 passed (190)
   Duration  4.75s

> backend@0.0.1 build
> nest build
(exited with code 0)
```

#### Backend `test:e2e` (3 consecutive runs)
```text
=== E2E RUN 1/3 ===
 ✓ test/subscriptions.e2e-spec.ts (8 tests) 10796ms
 Test Files  16 passed (16)
      Tests  176 passed (176)
   Duration  31.10s

=== E2E RUN 2/3 ===
 ✓ test/subscriptions.e2e-spec.ts (8 tests) 10387ms
 Test Files  16 passed (16)
      Tests  176 passed (176)
   Duration  31.77s

=== E2E RUN 3/3 ===
 ✓ test/subscriptions.e2e-spec.ts (8 tests) 10743ms
 Test Files  16 passed (16)
      Tests  176 passed (176)
   Duration  31.55s
```

#### Frontend `lint`, `test` (`npx vitest run --maxWorkers=2`), and `build`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 77ms on 114 files with 116 rules using 8 threads.

 RUN  v5.0.0 D:/projects/bizflows/frontend

 ✓ src/pages/billing/BillingPage.test.tsx (2 tests) 261ms
 ✓ src/components/ApiErrorMessage.test.tsx (2 tests) 126ms
 ... (26 other test files) ...

 Test Files  28 passed (28)
      Tests  80 passed (80)
   Duration  63.53s

> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/ApiErrorMessage-Djvg1F0V.js                   0.46 kB │ gzip:   0.32 kB
dist/assets/BillingPage-WXQ5TyyL.js                       4.90 kB │ gzip:   1.60 kB
✓ built in 1.56s
```
