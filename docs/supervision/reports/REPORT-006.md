# REPORT-006

- **Branch:** `supervision/006`
- **Base commit:** `6b72c3a6020125cc5eb099971d8182fb3d84336b` (`main`)
- **Head commit:** See `git log -1` on `supervision/006` (committed alongside this report)

## Per task

### T1 — Change plan only at renewal
- **Status:** done
- **Files changed:**
  - `backend/src/platform/platform-organizations.service.ts`
  - `backend/test/subscriptions.e2e-spec.ts`
  - `frontend/src/platform/api.ts`
  - `frontend/src/platform/PlatformOrganizationDetailPage.tsx`
  - `frontend/src/platform/PlatformPlansAndPayments.test.tsx`
- **How verified:**
  - Inside `PlatformOrganizationsService.recordPayment` (under the existing `SELECT ... FOR UPDATE` lock on `subscriptions`), if `paid_until` is in the future and `dto.planCode !== sub.plan_code`, throws `409 ConflictException` with `code: 'PLAN_CHANGE_NOT_ALLOWED'`, `currentPlan`, and `paidUntil` before writing anything.
  - Same-plan payments extend `paid_until` at any time; any plan is accepted when `paid_until` is null or in the past (including the 7-day grace period).
  - `PlatformApiError` preserves `code`, `currentPlan`, and `paidUntil`; `PlatformOrganizationDetailPage` displays `"Plan changes are only allowed at renewal. Current plan: <plan>, paid until <date>."`.
  - Verified in `backend/test/subscriptions.e2e-spec.ts` (same-plan extension, different-plan 409 with zero writes, different-plan allowed in grace and after expiry, parallel payments for two different plans on an unpaid business yielding `[201, 409]`) and `frontend/src/platform/PlatformPlansAndPayments.test.tsx`.

### T2 — Paid months start when the trial ends
- **Status:** done
- **Files changed:**
  - `backend/src/common/subscription-state.ts`
  - `backend/src/organizations/organizations.service.ts`
  - `backend/src/platform/platform-organizations.service.ts`
  - `backend/test/subscriptions.e2e-spec.ts`
  - `frontend/src/features/organizations/api.ts`
  - `frontend/src/layout/AppLayout.tsx`
  - `frontend/src/layout/AppLayout.test.tsx`
  - `frontend/src/pages/billing/BillingPage.tsx`
  - `frontend/src/pages/billing/BillingPage.test.tsx`
  - `frontend/src/platform/PlatformOrganizationDetailPage.tsx`
  - `frontend/src/platform/PlatformPlansAndPayments.test.tsx`
- **How verified:**
  - `recordPayment` computes `period_start = GREATEST(now(), COALESCE(paid_until, now()), COALESCE(trial_ends_at, now()))` and `period_end = period_start + make_interval(months => months)`.
  - `computeSubscription` evaluates `trialEndsAt > now` before `paidUntil + 7 days >= now`, so a business stays `trialing` with Business limits until `trial_ends_at`, and transitions to `active` with the paid plan's limits once the trial ends.
  - `GET /organizations/current/billing` returns `upcomingPlanCode`, `upcomingPlanName`, and `upcomingPlanStartsAt` when paid during trial.
  - Tenant `AppLayout` suppresses the `"Your trial ends in X day(s)"` warning banner when `subscription.paidUntil` is set during trial; `BillingPage` displays `"Your <plan> plan starts on <date>."`; `PlatformOrganizationDetailPage` shows both `Trial ends` and `Paid until` dates.
  - Verified in `backend/test/subscriptions.e2e-spec.ts` (payment during trial keeps Business limits & sets `periodStart = trial_ends_at`, paid plan applies after trial ends, second business with no trial starts period at `now()`), `BillingPage.test.tsx`, `AppLayout.test.tsx`, and `PlatformPlansAndPayments.test.tsx`.

## Product Owner PowerShell commands

No new migrations or environment variables were added. Pull and restart the servers as usual:

```powershell
# Backend
cd backend
npm run start:dev

# Frontend (second terminal)
cd frontend
npm run dev
```

## Command output

### Backend `lint`, `tsc --noEmit`, `test`, `build`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 119ms on 258 files with 96 rules using 8 threads.

(npx tsc --noEmit exited with code 0, no output)

> backend@0.0.1 test
> vitest run

 Test Files  22 passed (22)
      Tests  190 passed (190)
   Duration  12.67s

> backend@0.0.1 build
> nest build
(exited with code 0)
```

### Backend `test:e2e` (3 consecutive runs, `--maxWorkers=4`)
```text
=== E2E RUN 1/3 ===
 ✓ test/subscriptions.e2e-spec.ts (11 tests) 20181ms
 Test Files  16 passed (16)
      Tests  179 passed (179)
   Duration  95.18s

=== E2E RUN 2/3 ===
 ✓ test/subscriptions.e2e-spec.ts (11 tests) 16168ms
 Test Files  16 passed (16)
      Tests  179 passed (179)
   Duration  101.88s

=== E2E RUN 3/3 ===
 ✓ test/subscriptions.e2e-spec.ts (11 tests) 24911ms
 Test Files  16 passed (16)
      Tests  179 passed (179)
   Duration  113.02s
```

### Frontend `lint`, `test` (`npx vitest run --maxWorkers=1`), and `build`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 56ms on 114 files with 116 rules using 8 threads.

 RUN  v5.0.0 D:/projects/bizflows/frontend

 ✓ src/platform/PlatformPlansAndPayments.test.tsx (3 tests) 2774ms
 ✓ src/layout/AppLayout.test.tsx (4 tests) 3181ms
 ✓ src/pages/billing/BillingPage.test.tsx (3 tests) 1633ms
 ... (25 other test files) ...

 Test Files  28 passed (28)
      Tests  83 passed (83)
   Duration  152.72s

> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/BillingPage-DC9TLoAR.js                       5.16 kB │ gzip:   1.68 kB
dist/assets/PlatformOrganizationDetailPage-2A7DCNdN.js   14.54 kB │ gzip:   3.81 kB
✓ built in 2.18s
```

## Migrations added
None.

## Deviations from the instruction
None.

## Observations and open questions
- Updated the existing T3 parallel duplicate payment test in `backend/test/subscriptions.e2e-spec.ts` to expect `subscriptionState === 'trialing'` (instead of `'active'`) because that test pays during a first business's 30-day trial, which under T2 now remains `trialing` with Business limits until `trial_ends_at`.
