# INSTRUCTION-001: security and trust fixes

You are the implementer on BizFlow. First read `CLAUDE.md`, `docs/supervision/README.md`
and sections 9 and 11 of `docs/supervision/ARCHITECTURE-CHECKPOINT.md`.
Do only the tasks below. Do not start platform administration or Step 11C/D/E.

## Before you start
Run `git status`. If there are uncommitted changes (InvoicesPage.tsx, QuotationsPage.tsx),
do not include or discard them without the owner's answer: show the diff summary and ask.
Then branch `supervision/001` from `main`.

## T1. Owner protection (critical)
- Only an Owner may invite with role `owner`, grant `owner`, or remove or demote an Owner.
- Enforce in the service layer, not only the UI. Keep last-owner protection.
- Re-check at invitation acceptance: a pending `owner` invitation created by a non-owner is refused.
- Hide the `owner` option from Admins on the Team page.
- Accept: e2e tests show an Admin gets 403 for each action and an Owner succeeds.
- Report any existing pending `owner` invitations or unexpected owners in the dev database. Do not change them.

## T2. Audit team changes
Write `audit_logs` entries for invite, revoke, accept, role change and removal, through `AuditService`.
Accept: one test per action.

## T3. Make CI test row-level security
In `.github/workflows/ci.yml` run migrations as the owner (`MIGRATION_DATABASE_URL`) and the
application and tests as `bizflow_app` (`DATABASE_URL`). If a test helper needs elevated access,
give that helper its own connection. Do not loosen any policy.
Accept: CI is green; the report shows which role the e2e tests connected as.

## T4. Fix the failing concurrency test
`test/tenant-isolation.e2e-spec.ts`: call `await app.listen(0)` before the parallel requests
(or once in `beforeAll`). Do not reduce the number of requests.
Accept: the full e2e suite passes three times in a row.

## T5. Dashboard totals
In `frontend/src/pages/OverviewPage.tsx`, drafts and void invoices must not count as billed or
outstanding. Compute outstanding per invoice from issued invoices and their completed payments.
The draft row in the status breakdown may stay, but percentages must say what they are a share of.
Accept: component test with one draft, one sent, one paid, one void invoice.

## T6. Bad identifiers
An invalid UUID in any route parameter or in `X-Organization-Id` returns 400, never 500.
Accept: e2e tests for the header and at least three routes.

## T7. Email normalization
Trim and lowercase emails on register, login and invite. Add a new migration that normalizes
existing rows. If two accounts would collide, the migration must stop and report them.
Accept: e2e test that the second spelling gets 409 and either spelling can log in.

## T8. Login rate limiting
Use `@nestjs/throttler` (approved for this task) on login, register and refresh, with limits
configurable by environment so tests are not flaky.
Accept: e2e test that repeated failed logins receive 429.

## Finish
Run lint, `tsc --noEmit`, unit, e2e and build for backend; lint, test and build for frontend.
Write `docs/supervision/reports/REPORT-001.md` using the template in the protocol,
commit, push `supervision/001`, and stop. Do not merge.
