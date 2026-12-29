# REVIEW-004 — verdict: ACCEPTED after Rework 1 (first pass: REWORK)

Branch `supervision/004`, commit `4348597`. Date: 2026-12-29. Three small fixes; the design is sound.

## Verified independently (Node 24, PostgreSQL 16, Linux, fresh database)

- Unit 190/190, e2e 165/165 (three runs, plus database time zones Pacific/Auckland and America/Buenos_Aires), frontend 69/69, `tsc` clean, builds OK, new migration down and up.
- On a suspended business: writes refused with `ORGANIZATION_SUSPENDED` (with, without and with upper-case organization header), reads work, the tenant never receives the reason.
- Platform list and detail expose no business or money data; bad input returns 400 except as in R3.
- Browser: suspend needs a reason, banner and refusal message on the tenant side, reactivation removes them, platform list usable at 390px, no page errors.

## Fix

**R1. Simultaneous suspends all succeed.** Eight parallel `POST .../suspend` on a business never suspended before: up to four returned 200, each wrote an audit entry, and the last reason replaced the others. T3 requires 409. Cause: `SELECT ... FOR UPDATE` locks nothing when no status row exists. Make the write itself decide, for example `INSERT ... ON CONFLICT (organization_id) DO UPDATE ... WHERE organization_status.status <> 'suspended' RETURNING organization_id`, and return 409 when no row comes back, before writing the audit entry.
**Accept:** e2e sending parallel suspends to several new businesses: exactly one 200 and one audit entry each. The same for reactivate.

**R2. "Created" dates are wrong on the platform screens.** `organizations.created_at` and `memberships.created_at` are `timestamp` without zone, written in the database session's zone and read by Node in its own. With the database in UTC and the server in UTC+2, a business created at 16:22 shows 14:22, while "Suspended at" beside it is right. Convert in the platform queries (`created_at::timestamptz`). Do not change the columns in this step.
**Accept:** e2e where the database and Node time zones differ: `createdAt` from list and detail is within a minute of the real time.

**R3. A NUL character returns 500** in `search` and in the suspension `reason`. Return 400.
**Accept:** e2e.

## How to deliver

Same branch. Add a "Rework 1" section to `REPORT-004.md` with the real command output, commit, push, stop.

## Notes, not to fix now

- `%` and `_` in `search` act as wildcards.
- A suspended owner can still create another business. Decide with plans and billing.
- Page-level create buttons stay enabled while suspended; the server refuses and the message is clear.
- Naive timestamp columns across the tenant tables must become `timestamptz` before real data.

## Re-review of Rework 1 — ACCEPTED

Commit `0fec6d5`. Date: 2026-12-29.

- Fresh database: unit 190/190, frontend 69/69, `tsc` clean, builds OK, migration down and up. E2e 168/168 in five runs; the first run had one failure (below).
- R1 fixed: parallel suspends and reactivates on a running server gave exactly one 200 and one audit entry (10 businesses before the sign-up rate limit stopped my script).
- R2 fixed: with database UTC and server UTC+2, `createdAt` for business and member is correct to the second.
- R3 fixed: NUL in search or reason returns 400.

**To fix in the next instruction (T0): the new R1 e2e is flaky.** It failed with `ECONNRESET` in 3 of 14 runs of its file. Parallel supertest requests hit a server that is not listening. Adding `await app.listen(0);` after `await app.init();` in `platform-organizations.e2e-spec.ts` gave 0 failures in 20 runs (tried locally, not committed). The application is not affected.
