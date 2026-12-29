# REVIEW-001

**Verdict: REWORK** (three small items). Do not merge `supervision/001` yet.

- Reviewed: `supervision/001` at `2172a25` (implementation `895e2d9`), base `e3f9721`
- Reviewer environment: Linux, Node 22, PostgreSQL 16, Redis. CI uses Node 24 and PostgreSQL 17.

## What was verified

| Check | Result |
|---|---|
| Backend lint, `tsc --noEmit`, build | Clean |
| Backend unit tests | 181/181 |
| Backend e2e, three runs, fresh database, CI environment | 139/139 each time |
| Migrations and e2e on a brand-new PostgreSQL cluster | Pass |
| Frontend tests and build; lint | 53/53; same 5 older warnings |
| Existing tests weakened or removed | None |
| Existing migrations edited | None |
| New dependencies | Only `@nestjs/throttler` (approved) |

| Task | Result | How it was checked |
|---|---|---|
| T1 Owner protection | Passes as written; see R1, R3 | Admin got 403 on invite, grant, demote and remove Owner |
| T2 Audit | Pass | Code, tests, rows in the database |
| T3 CI role | Pass locally | Simulated CI as `bizflow_app`. GitHub CI has **not** run |
| T4 Concurrency test | Pass | Three full runs |
| T5 Dashboard | Pass | 40 draft invoices now show 0.00 billed and outstanding |
| T6 Bad identifiers | Pass | All 30 `:id` routes returned 400 |
| T7 Email case | Pass | Migration stopped on colliding accounts, listed them, changed nothing; succeeded after they were resolved |
| T8 Rate limiting | Limit works; see R2 | 429 after 10 attempts; changing `X-Forwarded-For` did not bypass it |

The report matches what was observed, with one correction: pushing `supervision/001` does not start CI. The workflow runs only on pull requests and pushes to `main`.

## Rework

Stay on branch `supervision/001`. The rules in `docs/supervision/README.md` still apply.

### R1. A business can be left with no Owner (critical)
Two Owners who remove each other at the same moment both succeed. Reproduced 15 times out of 15; each organization ended with zero Owners. `assertNotLastOwner` counts without a lock. This weakness predates this branch, and INSTRUCTION-001 did not call it out.

Fix: in `updateMemberRole` and `removeMember`, take a per-organization lock inside the request transaction, for example `pg_advisory_xact_lock(hashtextextended(<organizationId>, 0))`, **before** reading any membership. Use the same lock in `acceptInvitation` before the inviter check.

Accept when:
- An e2e test runs, repeatedly: two Owners removing each other at once; two Owners demoting each other at once; one Owner removing the other while demoting themselves. The organization always keeps at least one Owner.
- The report lists any organization in the dev database with no Owner (read only, change nothing).

### R2. Rate limiting signs valid users out
If `/auth/refresh` returns 429, `frontend/src/lib/api.ts` treats it as an expired session and signs the user out. Reproduced in a browser. The login page also shows the raw text `ThrottlerException: Too Many Requests`.

Fix:
- Clear the session only when refresh is refused (400, 401, 403). On 429, 5xx or a network error, keep the session and show a retry message.
- On 429, show: "Too many attempts. Please wait a minute and try again."
- Give `/auth/refresh` its own, higher limit, configurable by env (default 60 per minute).

Accept when: a frontend test shows a 429 on refresh keeps the user signed in; a test covers the login message; an e2e test covers the separate refresh limit.

### R3. An Admin can revoke an Owner invitation
An Admin cannot create an Owner invitation but can cancel one. Allow only an Owner to revoke an invitation whose role is `owner`, and hide that button from Admins.

Accept when: an e2e test shows Admin 403 and Owner success.

## Finish
Run all checks from INSTRUCTION-001, add a "Rework 1" section to `docs/supervision/reports/REPORT-001.md`, commit, push `supervision/001`, stop. Do not merge.

## Before any deployment (not part of this rework)
- Behind a reverse proxy, `trust proxy` must be configured. Without it all users share one rate limit.
- Rate-limit counters are held in memory, per server instance.
- The email migration updates `invitations`, which has forced row-level security. A migration role that is not a superuser would silently update no rows there.
- Database role passwords are still hard-coded in migrations.
