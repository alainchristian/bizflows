# REPORT-001

Branch / base commit / head commit:
- Branch: `supervision/001`
- Base commit (`main`): `e3f9721f8268b1a82f1f6117495d5d4ad2c3c014`
- Implementation commit: `895e2d913920c6bbb4795254e986e079a9b9050b` (followed by this report commit)

## Per task

### T1. Owner protection (critical)
- **Status:** done
- **Files changed:**
  - `backend/src/organizations/team.service.ts`
  - `backend/src/organizations/team.controller.ts`
  - `backend/src/organizations/team.service.spec.ts`
  - `backend/test/team.e2e-spec.ts`
  - `frontend/src/features/team/schemas.ts`
  - `frontend/src/pages/team/TeamPage.tsx`
- **How verified:**
  - Service-layer enforcement in `TeamService` (`assertActorIsOwner`): only an `owner` may invite with role `owner`, grant `owner`, modify/demote an `owner`, or remove an `owner`. Last-owner protection (`assertNotLastOwner`) preserved.
  - `acceptInvitation` establishes `tenantContext.setOrganizationId(invitation.organizationId)` after verifying the pending, non-expired invitation for the caller's email, then re-checks that `invitedByUserId` is currently an `owner` in that organization before granting `owner` (throwing 403 and rolling back otherwise).
  - Frontend `TeamPage.tsx` hides the `owner` invite option from Admins (shown only when `myRole === 'owner'`) and hides the Remove button on Owner rows for non-Owners.
  - Unit tests in `team.service.spec.ts` (7/7 passed) and E2E tests in `team.e2e-spec.ts` (Admin gets 403 for invite-owner, grant-owner, demote-owner, remove-owner; Owner succeeds; pending owner invitation from a demoted inviter gets 403 on accept).
- **Dev database check (read-only, no rows modified):**
  - Pending `owner` invitations: `0` (`[]`)
  - Organizations with more than 1 owner: `0` (`[]`)
  - Owners summary: `347` owners across `347` organizations (`1` owner per organization)

### T2. Audit team changes
- **Status:** done
- **Files changed:**
  - `backend/src/organizations/organizations.module.ts`
  - `backend/src/organizations/team.controller.ts`
  - `backend/src/organizations/team.service.ts`
  - `backend/src/organizations/team.service.spec.ts`
  - `backend/test/team.e2e-spec.ts`
- **How verified:**
  - Imported `AuditModule` into `OrganizationsModule` and recorded `audit_logs` via `AuditService.record` for all 5 team mutations: `invitation.created`, `invitation.revoked`, `invitation.accepted`, `membership.role_changed`, `membership.removed`.
  - Five dedicated E2E tests in `backend/test/team.e2e-spec.ts` (one per action), verifying persisted rows via `queryAuditLogs`.

### T3. Make CI test row-level security
- **Status:** done
- **Files changed:**
  - `.github/workflows/ci.yml`
  - `backend/test/tenant-isolation.e2e-spec.ts`
- **How verified:**
  - Updated `.github/workflows/ci.yml` so `MIGRATION_DATABASE_URL` connects as `bizflow` (table owner for DDL/migrations) and `DATABASE_URL` connects as `bizflow_app` (`NOSUPERUSER NOBYPASSRLS`) for the application and E2E tests. No RLS policies were loosened; existing test helpers (`backdateColumn`, `queryAuditLogs`) already set `app.current_org_id` / `app.current_user_id` on their `QueryRunner` and pass under `bizflow_app`.
  - Added an E2E assertion in `backend/test/tenant-isolation.e2e-spec.ts` querying `SELECT current_user AS role_name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user` and asserting `rolsuper === false` and `rolbypassrls === false`.
  - Role connected as during E2E runs: `bizflow_app` (`rolsuper = false`, `rolbypassrls = false`).

### T4. Fix the failing concurrency test
- **Status:** done
- **Files changed:**
  - `backend/test/tenant-isolation.e2e-spec.ts`
- **How verified:**
  - Replaced `await app.init()` with `await app.listen(0)` in `beforeAll` of `backend/test/tenant-isolation.e2e-spec.ts` without reducing the number of parallel requests (`ROUNDS = 25`).
  - Ran the full backend E2E suite three times consecutively: 13/13 files, 139/139 tests passed on all three runs.

### T5. Dashboard totals
- **Status:** done
- **Files changed:**
  - `frontend/src/pages/OverviewPage.tsx`
  - `frontend/src/pages/OverviewPage.test.tsx`
- **How verified:**
  - Excluded `draft` and `void` invoices from `Total Billed` and `Outstanding Balance`.
  - Computed `Outstanding Balance` per issued invoice (`sent`, `partially_paid`, `overdue`, `paid`) using each invoice's completed payments.
  - Updated the status breakdown percentages to explicitly state `% of non-void` (and updated the card subtitle to note drafts are excluded from Total Billed).
  - Added component test in `frontend/src/pages/OverviewPage.test.tsx` with one `draft`, one `sent` (partially paid), one `paid`, and one `void` invoice (2/2 tests passed).

### T6. Bad identifiers
- **Status:** done
- **Files changed:**
  - `backend/src/common/guards/organization-context.guard.ts`
  - `backend/src/common/guards/organization-context.guard.spec.ts`
  - `backend/src/crm/customers.controller.ts`
  - `backend/src/crm/leads.controller.ts`
  - `backend/src/invoicing/credit-notes.controller.ts`
  - `backend/src/invoicing/invoices.controller.ts`
  - `backend/src/organizations/invitation-accept.controller.ts`
  - `backend/src/organizations/team.controller.ts`
  - `backend/src/payments/payments.controller.ts`
  - `backend/src/sales/catalog-items.controller.ts`
  - `backend/src/sales/tax-rules.controller.ts`
  - `backend/src/sales/quotations/quotations.controller.ts`
  - `backend/test/tenant-isolation.e2e-spec.ts`
- **How verified:**
  - Validated `X-Organization-Id` with `isUUID` in `OrganizationContextGuard`, returning 400 `BadRequestException` before querying Postgres.
  - Added `ParseUUIDPipe` to every UUID `@Param(...)` across all 10 backend controllers with route parameters.
  - Added unit test in `organization-context.guard.spec.ts` and 5 E2E tests in `tenant-isolation.e2e-spec.ts` (`X-Organization-Id` header + `/crm/customers/:id`, `/invoicing/invoices/:id`, `/payments/:id`, `/invitations/:id/accept`), all asserting 400.

### T7. Email normalization
- **Status:** done
- **Files changed:**
  - `backend/src/auth/dto/register.dto.ts`
  - `backend/src/auth/dto/login.dto.ts`
  - `backend/src/organizations/dto/invite-member.dto.ts`
  - `backend/src/auth/auth.service.ts`
  - `backend/src/users/users.service.ts`
  - `backend/src/organizations/team.service.ts`
  - `backend/src/database/migrations/1788600000007-NormalizeEmails.ts`
  - `backend/src/auth/auth.service.spec.ts`
  - `backend/test/auth.e2e-spec.ts`
- **How verified:**
  - Added `@Transform` trim+lowercase on `RegisterDto`, `LoginDto`, and `InviteMemberDto`, plus service-layer normalization in `AuthService`, `UsersService`, and `TeamService`.
  - Added migration `1788600000007-NormalizeEmails.ts` that checks for `lower(trim(email))` collisions in `users` and throws an error reporting all colliding accounts if any exist, otherwise normalizes `users.email` and `invitations.email` and adds `UNIQUE INDEX "UQ_users_email_lower"`.
  - Executed migration cleanly against both `bizflow` (0 collisions) and `bizflow_test` (0 collisions).
  - Verified with unit test in `auth.service.spec.ts` and E2E test in `auth.e2e-spec.ts` confirming second spelling gets 409 and either spelling can log in (200).

### T8. Login rate limiting
- **Status:** done
- **Files changed:**
  - `backend/package.json`
  - `backend/package-lock.json`
  - `backend/src/config/env.validation.ts`
  - `backend/src/app.module.ts`
  - `backend/src/auth/auth.controller.ts`
  - `backend/vitest.config.e2e.ts`
  - `backend/test/auth.e2e-spec.ts`
- **How verified:**
  - Installed `@nestjs/throttler` (approved in instruction).
  - Configured `ThrottlerModule.forRootAsync` in `AppModule` with `AUTH_THROTTLE_TTL_MS` (default `60000`) and `AUTH_THROTTLE_LIMIT` (default `10`), validated in `env.validation.ts`.
  - Applied `@UseGuards(ThrottlerGuard)` on `POST /auth/register`, `POST /auth/login`, and `POST /auth/refresh`.
  - Set `AUTH_THROTTLE_LIMIT: '1000'` in `vitest.config.e2e.ts` so unrelated E2E fixtures never flake, and added a dedicated E2E test in `auth.e2e-spec.ts` overriding the throttler limit to `3` and asserting 3x 401 followed by 429.

## Command output

### Backend: lint, tsc --noEmit, test, build
```text
=== BACKEND LINT ===

> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 143ms on 218 files with 96 rules using 8 threads.
=== BACKEND TSC ===
(exit 0, no output)
=== BACKEND UNIT ===

> backend@0.0.1 test
> vitest run

 RUN  v4.1.11 D:/projects/bizflows/backend

 ✓ src/sales/quotations/quotation-status.state-machine.spec.ts (18 tests) 14ms
 ✓ src/app.controller.spec.ts (1 test) 446ms
 ✓ src/sales/catalog-items.service.spec.ts (8 tests) 24ms
 ✓ src/crm/leads.service.spec.ts (4 tests) 19ms
 ✓ src/sales/tax-calculation.service.spec.ts (16 tests) 16ms
 ✓ src/sales/quotations/quotations.service.spec.ts (12 tests) 32ms
 ✓ src/organizations/organizations.service.spec.ts (6 tests) 21ms
 ✓ src/invoicing/invoices.service.spec.ts (11 tests) 89ms
 ✓ src/payments/payments.service.spec.ts (10 tests) 150ms
 ✓ src/auth/auth.service.spec.ts (11 tests) 1842ms
 ✓ src/reports/reports.service.spec.ts (6 tests) 20ms
 ✓ src/crm/customers.service.spec.ts (4 tests) 18ms
 ✓ src/sales/tax-rules.service.spec.ts (5 tests) 19ms
 ✓ src/common/guards/organization-context.guard.spec.ts (7 tests) 20ms
 ✓ src/invoicing/invoice-status.state-machine.spec.ts (28 tests) 17ms
 ✓ src/common/database/tenant-scoped.repository.spec.ts (7 tests) 19ms
 ✓ src/common/permissions/role-permissions.spec.ts (9 tests) 12ms
 ✓ src/invoicing/credit-notes.service.spec.ts (3 tests) 17ms
 ✓ src/common/guards/permission.guard.spec.ts (5 tests) 14ms
 ✓ src/users/users.service.spec.ts (3 tests) 13ms
 ✓ src/organizations/team.service.spec.ts (7 tests) 17ms

 Test Files  21 passed (21)
      Tests  181 passed (181)
   Start at  11:20:01
   Duration  7.24s

=== BACKEND BUILD ===

> backend@0.0.1 build
> nest build
(exit 0)
```

### Backend: test:e2e (3 consecutive runs, connecting as `bizflow_app`)
```text
=== E2E RUN 1 / 3 ===
 Test Files  13 passed (13)
      Tests  139 passed (139)
   Duration  30.36s

=== E2E RUN 2 / 3 ===
 Test Files  13 passed (13)
      Tests  139 passed (139)
   Duration  24.97s

=== E2E RUN 3 / 3 ===
 Test Files  13 passed (13)
      Tests  139 passed (139)
   Duration  23.02s

ALL 3 E2E RUNS PASSED
```

### Frontend: lint, test, build
```text
=== FRONTEND LINT ===

> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 216ms on 91 files with 116 rules using 8 threads.

=== FRONTEND TEST ===

> frontend@0.0.0 test
> vitest run

 RUN  v5.0.0 D:/projects/bizflows/frontend

 Test Files  19 passed (19)
      Tests  53 passed (53)
   Start at  11:19:06
   Duration  29.63s

=== FRONTEND BUILD ===

> frontend@0.0.0 build
> tsc -b && vite build

vite v8.2.2 building client environment for production...
✓ built in 3.49s
```

## Migrations added
- `backend/src/database/migrations/1788600000007-NormalizeEmails.ts` (`NormalizeEmails1788600000007`): aborts with collision report if `lower(trim(email))` duplicates exist in `users`, normalizes existing `users.email` and `invitations.email` rows, and creates `UQ_users_email_lower`.

## Deviations from the instruction
None. Before branching `supervision/001`, the two pre-existing uncommitted formatting diffs in `InvoicesPage.tsx` and `QuotationsPage.tsx` were shown to the Product Owner, who instructed to discard them.

## Observations and open questions
- `frontend` `oxlint` reports 5 pre-existing React Compiler warnings (in `main.tsx`, `InvoiceBuilderPage.tsx`, `QuotationBuilderPage.tsx`, `DataTable.tsx`, and `AccountPage.tsx`), 0 errors, and 0 warnings in files touched by this instruction.
- Local E2E runs against `bizflow_test` (as `bizflow_app`) are green; GitHub Actions CI will verify `.github/workflows/ci.yml` on push/PR for `supervision/001`.

---

## Rework 1

Rework implementation commit: `71c0c0696eec5ed778192f9c08e9f152ab92c5c2` (on `supervision/001`, after `ebcfd0f`)

### R1. Concurrent last-owner protection (critical)
- **Status:** done
- **Files changed:**
  - `backend/src/common/memberships/memberships.service.ts`
  - `backend/src/organizations/team.service.ts`
  - `backend/src/organizations/team.service.spec.ts`
  - `backend/test/team.e2e-spec.ts`
- **How verified:**
  - Added `MembershipsService.lockOrganization(organizationId)` executing `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))` inside the request transaction.
  - Called `lockOrganization` **before** reading any membership in `TeamService.updateMemberRole`, `TeamService.removeMember`, and `TeamService.acceptInvitation` (right after `tenantContext.setOrganizationId(invitation.organizationId)`, before the inviter role check).
  - Updated `team.e2e-spec.ts` to bind once via `await app.listen(0)` and added three repeated (5x each) concurrency E2E tests:
    1. Two Owners removing each other concurrently (`Promise.all`)
    2. Two Owners demoting each other concurrently (`Promise.all`)
    3. One Owner removing the other while demoting themselves concurrently (`Promise.all`)
    All assertions confirmed at least one Owner always remains.
- **Dev database check (read-only, no rows modified):**
  - Organizations with no Owner: `0` (`[]`) out of `347` total organizations.

### R2. Rate limiting and refresh 429 handling
- **Status:** done
- **Files changed:**
  - `backend/src/config/env.validation.ts`
  - `backend/src/app.module.ts`
  - `backend/src/auth/auth.controller.ts`
  - `backend/vitest.config.e2e.ts`
  - `backend/test/auth.e2e-spec.ts`
  - `frontend/src/lib/api.ts`
  - `frontend/src/lib/api.test.ts`
  - `frontend/src/pages/auth/LoginPage.tsx`
  - `frontend/src/pages/auth/LoginPage.test.tsx`
- **How verified:**
  - Configured a separate `refresh` throttler bucket (`AUTH_REFRESH_THROTTLE_TTL_MS`, default `60000`; `AUTH_REFRESH_THROTTLE_LIMIT`, default `60`) in `AppModule` / `env.validation.ts`, with `@SkipThrottle({ refresh: true })` on `register`/`login` and `@SkipThrottle({ auth: true })` on `refresh`.
  - Updated `frontend/src/lib/api.ts` so `apiRequest` clears the auth/org session **only** when `/auth/refresh` returns `400`, `401`, or `403`. On `429`, `5xx`, or network errors, the session is preserved and a retry error is thrown.
  - Normalized `429` errors (both direct and during refresh, plus defensive handling on `LoginPage.tsx`) to `"Too many attempts. Please wait a minute and try again."` instead of raw `ThrottlerException: Too Many Requests`.
  - Added `frontend/src/lib/api.test.ts` (4 tests covering 429/5xx/network refresh keeping session, 401 refresh clearing session, and direct 429 message), `LoginPage.test.tsx` test for the 429 message, and `auth.e2e-spec.ts` test proving `/auth/refresh` has its own higher limit independent of `/auth/login`.

### R3. Forbid Admin from revoking Owner invitations
- **Status:** done
- **Files changed:**
  - `backend/src/organizations/invitations/invitations.service.ts`
  - `backend/src/organizations/team.controller.ts`
  - `backend/src/organizations/team.service.ts`
  - `backend/src/organizations/team.service.spec.ts`
  - `backend/test/team.e2e-spec.ts`
  - `frontend/src/pages/team/TeamPage.tsx`
- **How verified:**
  - `TeamService.revokeInvitation` now looks up the pending invitation via `InvitationsService.findPendingById(id)` and requires the actor to be an `owner` when `pending.role === MembershipRole.OWNER` (throwing 403 otherwise).
  - `TeamPage.tsx` hides the `Revoke` button on pending `owner` invitations when `myRole !== 'owner'`.
  - Verified by unit test in `team.service.spec.ts` and E2E test in `team.e2e-spec.ts` (Admin gets 403, Owner gets 200).

### Rework 1 command output

#### Backend: lint, tsc --noEmit, test, build
```text
=== BACKEND LINT ===

> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 60ms on 218 files with 96 rules using 8 threads.
=== BACKEND TSC ===
(exit 0, no output)
=== BACKEND UNIT ===

> backend@0.0.1 test
> vitest run

 Test Files  21 passed (21)
      Tests  182 passed (182)
   Start at  11:42:29
   Duration  7.70s

=== BACKEND BUILD ===

> backend@0.0.1 build
> nest build
(exit 0)
```

#### Backend: test:e2e (3 consecutive runs, connecting as `bizflow_app`)
```text
=== E2E RUN 1 / 3 ===
 Test Files  13 passed (13)
      Tests  144 passed (144)
   Duration  36.58s

=== E2E RUN 2 / 3 ===
 Test Files  13 passed (13)
      Tests  144 passed (144)
   Duration  42.17s

=== E2E RUN 3 / 3 ===
 Test Files  13 passed (13)
      Tests  144 passed (144)
   Duration  56.20s

ALL 3 E2E RUNS PASSED
```

#### Frontend: lint, test, build
```text
=== FRONTEND LINT ===

> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 136ms on 92 files with 116 rules using 8 threads.

=== FRONTEND TEST ===

> frontend@0.0.0 test
> vitest run

 ✓ src/pages/auth/LoginPage.test.tsx (4 tests) 4868ms
 ✓ src/lib/api.test.ts (4 tests) 33ms

 Test Files  20 passed (20)
      Tests  58 passed (58)
   Duration  24.88s

=== FRONTEND BUILD ===

> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 2.85s
```
