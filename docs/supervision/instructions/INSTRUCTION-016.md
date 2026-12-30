# INSTRUCTION-016 — Show new customer answers on the dashboard

Branch: `supervision/016`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-016.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
A customer can now accept or decline a quotation from its link, but the business finds out only by opening that quotation.

## Part A — server
1. A quotation answered **through a share link** is "new" until someone in the business marks it seen. Staff-recorded answers are never new. Seen is shared by the whole business, not per user. Answers given before this change count as new.
2. Store when it was seen and by whom.
3. Endpoint listing new answers, newest first: quotation id and number, customer name, accepted or declined, responder name, reason, time, total, currency. Return the total count and at most 20 rows. Permission: `sales.quotations.view`.
4. Endpoints to mark one seen and to mark seen all answers up to the newest one the user was shown (an answer arriving in between stays new). Permission: `sales.quotations.manage`. Repeating either is harmless; the first seen time and user are kept. An unanswered quotation or a staff answer: 409. Another business's quotation: 404.
5. Marking seen changes nothing else on the quotation (status, response fields, `respondedAt`). It follows the existing suspended and read-only rules for writes; listing stays available when reading is.

## Part B — screens
- Dashboard: a "Customer answers" block with the count and the rows, each linking to the quotation, with "Mark as seen" and "Mark all as seen". Times in the business's time zone. Use "Declined", not "Rejected". No block content when there is nothing new beyond one short empty line.
- Opening a quotation does **not** mark it seen.
- The block refreshes when the dashboard is opened again or the window regains focus. After switching business, only that business's answers show, with no flash of the previous ones.
- Users without the permission to mark see no buttons.
- Works at 375 px, in light and dark, with the keyboard. A long name or reason wraps.

## Part C — tests
e2e for every rule in Part A: link answer listed; staff answer not; mark one; mark all with an answer arriving in between; repeated and simultaneous marking; 404 across businesses; 409 cases; permissions; read-only and suspended; more than 20. Frontend tests for Part B.

## Not in scope
E-mail or push notifications, a notification centre, live updates (websockets or polling), per-user read state, invoices or payments.

## Rules
New migration files only; `down` must work; no test file in the migrations folder. No new dependency (say why first and stop). No disabled RLS, no `bizflow_system` in a request. No weakened tests. Do not compare the app server's clock with the database's clock.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database and on a copy with existing data, revert and re-run, build; frontend lint, test, build. Put real command output in the report.
