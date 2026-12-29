# REVIEW-008 — Onboarding defects and CSV export

Branch `supervision/008`, commit `80fe659`. **Verdict: REWORK** (not merged).

## Checked and passing
- Fresh database, Node 24: backend lint, tsc, unit 196, e2e 181 (6 runs, three database time zones), migration revert/re-run, build. Frontend 110 tests, build. No dependency change.
- Part A in a browser: Rwanda and RWF listed first; a second business stays selected; an accepted invitation selects the joined business.
- Part B: all six buttons download a file with BOM and rows; button disabled for an incomplete custom range; 390 px has no sideways scroll.

## Part A is accepted. Part B must be fixed.

**E1. Cancelled downloads stop the whole API. (critical)**
With about 30,000 open invoices: start `type=receivables`, read the first bytes, close the connection. After the 10th time, every request to the API times out and stays that way until restart. `pg_stat_activity` shows 10 `bizflow_app` connections "idle in transaction".
Cause: the request transaction holds a pooled connection while the file is sent, and `writeChunk` waits for a `drain` that never comes. Slow clients hold connections the same way.

**E2. Large files repeat some rows and lose others. (critical)**
2,002 receivables rows: 8 invoices appear twice and 8 are missing. 902 customers: 6 twice, 6 missing.
Cause: `LIMIT/OFFSET` chunks over an `ORDER BY` with ties (equal days overdue and amount; equal totals and name). New rows arriving mid-export would shift the chunks too.

**Required change for E1 and E2** (this replaces the streaming requirement in INSTRUCTION-008, which was part of the cause):
1. Read all rows with **one query** (page 1, limit 50,001). No chunk loop.
2. More than 50,000 rows: answer 400 with a message asking for a narrower date range. Never truncate.
3. Build the CSV, then **return it** (for example `StreamableFile` with `@Res({ passthrough: true })`), so the interceptor commits and releases the connection before anything is sent. Remove `writeChunk`, `once(res,'drain')` and `res.destroy`.
4. Add a unique last sort key to every paginated report query (`i.id`, `p.id`, `c.id`). This also fixes on-screen paging.

Tests: more than 200 rows with identical sort values, export and on-screen pages each contain every id exactly once; the row limit (make it injectable so the test stays small); no database connection is held once the handler has returned.

**E3. The filename never reaches the browser.** Downloads are named `bizflow-revenue.csv`, without currency or dates, because CORS does not expose `Content-Disposition`. Add `exposedHeaders: ['Content-Disposition']` in `main.ts`, with a test.

**E4. "Days Overdue" is `-17` in the receivables CSV** for an invoice not yet due. Write `0`.

## Rules
No new dependency, no migration, no weakened tests, no disabled RLS. Update `REPORT-008.md` with a "Rework 1" section and real command output, commit, push, stop.

---

# Re-review of Rework 1 — commit `a683583`

**Verdict: ACCEPTED.**

- Fresh database, Node 24: tsc, lint, unit 197, e2e 183 (6 runs, three database time zones), migration revert/re-run, build. Frontend 110 tests, build.
- E1: 40 downloads cancelled mid-file, 40 hung up early and 15 left unread: no connection idle in transaction, API answered in 0.3 s.
- E2: 30,002 receivables exported in 0.8 s, one row each; 902 customers paged on screen, 902 distinct. Over 50,000 rows returns 400.
- E3: in a browser all six downloads carry the dated names. E4: no negative days overdue.

## Found during this re-review: fix first in the next instruction
**N1. Invoice numbers above 9999 are cut off in reports.** `reports.repository.ts` uses `LPAD(i.number::text, 4, '0')`, and PostgreSQL's `LPAD` truncates: 12345 shows as 1234. With 30,002 invoices the CSV had only 9,002 distinct numbers. Affects report screens and exports since Step 11 (older than this branch; earlier reviews missed it). The invoice pages, PDF and emails use `padStart` and are correct.
