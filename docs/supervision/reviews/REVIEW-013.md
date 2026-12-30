# Review 013: Issue a quotation or invoice without e-mail

**Verdict: REWORK (one defect).** Branch `supervision/013`, head `72aa673`.

## Verified
- Backend lint, tsc, 251 unit tests, build; 216 e2e tests three times, and again with the database in Pacific/Auckland, America/Buenos_Aires and UTC, all with default parallelism.
- Frontend lint, 143 tests, build.
- Migration 016 reverts and re-runs on a database with existing documents: 2034 of 2034 sent invoices and 252 of 252 quotations backfilled, no drafts touched, RLS still forced.
- API, invoices and quotations: issue without a customer e-mail; no second issue and no edit after issue; re-sends attach the identical PDF; other business 404; audit entries; a failing mail server leaves a draft a draft and an issued document unchanged; no stuck transactions.
- 15 rounds each of simultaneous send+send and issue+send: exactly one mail every time.
- Browser: buttons, confirmation, "Issued", "Emailed on", "Not emailed yet", the no-e-mail notice and link; no page errors.
- PDF of a draft created 40 days ago prints the day of issue in the business time zone.
- The new concurrency e2e test fails when the row lock is removed, so it guards the lock.

## Required: G1. "Email again" depends on the app server's clock
`wasEmailedInOrAfterCurrentTransaction` (both repositories) compares `emailed_at`, written by the **database** clock, with `requestStartedAt`, taken from the **application server** clock. When the app server's clock is behind, a normal re-send is refused.

Reproduced with the API clock set 60 s behind the database:

| Request | Result |
|---|---|
| First send of a draft | 201 |
| "Email again" 5 s later | 409 "already emailed by a concurrent request" |
| "Email again" 10 s later | 409 |

Expected 201 each time. On one machine the clocks match, so tests pass; with the app and database on separate hosts they need not.

### Fix
Decide without any clock. In `send` (invoices and quotations):
1. Read the document **without** a lock and remember `emailedAt`.
2. Lock it (`FOR UPDATE`) and read it again (a fresh object).
3. If `emailedAt` changed between the two reads, another request e-mailed it while this one waited: return 409.

Remove `wasEmailedInOrAfterCurrentTransaction` and `requestStartedAt`. A request that arrives after the first one has finished is a normal re-send and should succeed.

Another design is acceptable if it never compares the app server's time with the database's time.

### Tests
- New e2e, invoice and quotation: with the application's `Date` 60 s behind the database (for example `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime`), send a draft, then e-mail it again twice: all 201, three mails. It must fail on the current code.
- The simultaneous send+send and issue+send tests stay unchanged and pass, repeated.

## Not required
- The loops in migration 016 are redundant where the migrator is a superuser, as `docs/deployment.md` sets it up. They work; leave them.
- A user with an unverified e-mail can issue but not e-mail. This is correct: issuing sends nothing.
- Gemini ran e2e with `--no-file-parallelism`; default parallelism passed here.

## Gemini: what to do
Fix G1 on `supervision/013`, add a section "Rework 1" to `docs/supervision/reports/REPORT-013.md`, run lint, tsc, unit and e2e, push, and stop. Do not merge.

---

## Re-review of Rework 1 (head `e78cb96`)

**Verdict: ACCEPTED.** G1 is fixed.

- No app-server/database time comparison remains. `send` compares `emailed_at` read before and after the row lock, plus an in-memory counter for one process.
- With the API clock 60 s behind: first send and two re-sends all 201, three mails.
- The new G1 e2e test fails on the previous source (409) and passes now.
- Lint, tsc, 253 unit tests, build; 217 e2e tests three times and in three database time zones; frontend lint, 143 tests, build.
- 15 rounds each of simultaneous send+send and issue+send: one mail every time.
- Two API servers sharing one database, 30 rounds each of simultaneous draft sends and re-sends, invoices and quotations: one mail every time. Some re-sends returned 500 because my test servers used `memory` storage, which is not shared and is refused in production.

### Note for development
With the default `STORAGE_DRIVER=memory`, stored PDFs are lost when the API restarts, so "Email again" and "Download PDF" fail for documents issued earlier. Set `STORAGE_DRIVER=local` in `backend/.env`.
