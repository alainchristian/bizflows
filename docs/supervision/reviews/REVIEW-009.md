# REVIEW-009 — Invoice numbers, password reset, email verification

Branch `supervision/009`, commit `748f524`. **Verdict: REWORK** (not merged).

## Checked and passing
- Fresh database, Node 24: tsc, unit 197, e2e 188 (6 runs, three database time zones), migration revert/re-run, build. Frontend 116 tests, build. No dependency change.
- In a browser: register, banner, Resend, verification (signed in and signed out), forgot and reset password, new password works; 390 px has no sideways scroll.
- Part A is accepted.

## The API can be stopped for everyone (critical)
In each case below, 10 `bizflow_app` connections stayed "idle in transaction" and every later request timed out until a restart. The pool has 10.

**F1. Unknown addresses leak a connection each. (older, also on `main`; earlier reviews missed it)**
Ten requests, one after another, without signing in, to any path that does not exist (`GET /api/v1/does-not-exist`) or with the wrong method (`DELETE /api/v1/auth/me`). The middleware opens a transaction for `{*path}`; when no route matches, nothing commits or rolls back.

**F2. A request takes a second connection while holding one.** Simultaneous requests then wait on each other forever.
- `POST /auth/reset-password` and `POST /auth/verify-email`, 10 at once, junk token, without signing in (new).
- `POST /invoicing/invoices/:id/send`, 12 at once: the new `EmailVerifiedGuard` queries the pool. It works on `main`. Quotation send has the same guard.
- `GET /auth/me`, 12 at once (older, also on `main`: `UsersService` uses its own repository). This branch now calls it on every page load.

The tests pass because they never send more requests at once than the pool holds.

**Required**
1. A request uses **at most one** database connection. Everything inside a request transaction (`UsersService`, `AuthActionTokensService`, `EmailVerifiedGuard`, anything else) uses that connection. Public routes may instead be excluded from the middleware.
2. No transaction stays open whatever happens: unknown path, wrong method, rejected by a guard or pipe, handler error, client gone. Open it only for a matched route, or release it reliably. Do not release it while a handler is still using it.
3. New setting `DB_POOL_MAX` (default 10) and a connection wait timeout, so a shortage gives an error instead of waiting forever.
4. Tests: with `DB_POOL_MAX=1`, the whole e2e suite passes (if a test itself needs a second connection, say which and why). Add: 20 unknown paths then `/health` and a signed-in request succeed; 20 simultaneous requests to each route named above are all answered; no connection is idle in transaction afterwards.

## Other
**F3. An invited newcomer reaches a dead end.** Accepting gives "Check your inbox or click Resend in the top banner", but the invitation page has no banner and no Resend. Put a Resend button there, and say to reopen the invitation after verifying. Test it.

**F4. Reset is not one transaction** (from reading the code). The token is consumed, then the password is updated separately; a failure between the two burns the link. Do both in one transaction.

## Rules
No new dependency, no edit to existing migrations, no weakened tests, no disabled RLS. Add a "Rework 1" section to `REPORT-009.md` with real command output, commit, push, stop.

---

# Re-review of Rework 1 — commit `80b351b`

**Verdict: ACCEPTED.** F1 to F4 are fixed. Two test defects below go first in the next instruction.

- Fresh database, Node 24: tsc, unit 197, migration revert/re-run, build; frontend 117 tests, build. e2e 191/191 at default pool size and with `DB_POOL_MAX=1`, **only after** working around T1 and T2.
- F1: unknown paths, wrong method, 401, 400, 403: no connection held.
- F2: reset, verify, invoice send, `/auth/me` in bursts up to 1,000; 400 mixed requests; 150 requests hung up early: all answered, nothing idle in transaction, no errors logged.
- F3 in a browser: refused, Resend, new mail, verify, accept. F4: covered by the new test.

## Test defects (not product defects)
**T1. The new F2 test fails here on every run** (`ECONNRESET`, Linux): 20 parallel supertest requests against a server that is not listening. Adding `await app.listen(0)` after `app.init()` in `connection-pool.e2e-spec.ts` made it pass 3 of 3. It would likely fail in CI too.

**T2. Two overdue-invoice tests fail between 00:00 and 02:00 Kigali time (older, also on `main`).** `invoicing.e2e-spec.ts` builds "yesterday" in local time, the job compares with the UTC date. With `TZ=UTC` they pass. Build the date from the UTC day.

## Note for later
Invoice send and verification resend send mail while holding a database connection. Set mail timeouts, or send after commit, when a real email service is chosen.
