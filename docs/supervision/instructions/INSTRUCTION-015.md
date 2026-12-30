# INSTRUCTION-015 — Customer accepts or declines a quotation from the share link

Branch: `supervision/015`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-015.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
The customer can read a quotation from its link but must answer by phone or message, and the business records the answer by hand.

## Part A — server
1. Public endpoints to accept and to decline a quotation, addressed by the share token. Request: the responder's name (required, trimmed, 2–100 characters) and, when declining, an optional reason (up to 500 characters). Plain text; reject control characters including NUL with 400, not 500.
2. Allowed only when all are true: the link is active; the quotation is `sent`; `validUntil` is empty or not before today in the business's time zone; the business is neither suspended nor read-only. Suspended, unknown and switched-off links answer the same 404 as today. The other refusals answer 409 and change nothing.
3. Lock the quotation row and check after the lock. Simultaneous requests (accept+accept, accept+decline, against a staff accept/reject, and against switching off the link) give exactly one outcome. Once switching off has succeeded, no answer through that link is accepted.
4. Store on the quotation: when, whether it came from the share link or from staff, the responder's name, and the reason. Staff accept and reject record "staff" and keep their permission. Quotations answered before this change stay valid with these fields empty. A customer cannot reverse an answer.
5. Audit every answer. A link answer has no user as actor; record the name typed, never the token.
6. The public quotation response adds only: whether it can be answered now, and when and how it was answered (accepted or declined). It does not return the responder's name or the reason.
7. The rate limit and headers of the public endpoints apply to the new ones.
8. The answer window is `validUntil` only. Do not add a scheduler and do not change the stored status when a date passes.

## Part B — screens
- Public page: "Accept" and "Decline" when allowed. Each opens a confirmation asking for the name (and the optional reason), showing number and total. State plainly that the answer cannot be changed. Buttons are disabled while sending. After answering, show the result and date. After a 409, reload the document and say what happened.
- When the date has passed, say the quotation is no longer open and to contact the business. PDF download stays.
- Quotation detail page: "Accepted by <name> via share link on <date and time>" (business time zone), with the reason if declined; "recorded by staff" for staff answers.
- Fix REVIEW-014's note: `/d/:token` follows the device's light or dark setting even when the app's saved theme is dark.
- All of it works on a 375 px screen, in light and dark, with the keyboard.

## Part C — tests
e2e for every rule in Part A, including: no name, over-long and control characters 400; draft, already answered and past `validUntil` 409; `validUntil` today accepted, using a business time zone whose date differs from UTC; read-only 409 while viewing still works; suspended, unknown, switched-off 404; invoice token refused; the simultaneous cases, repeated; an accepted quotation converts to an invoice once; rate limit 429.
Frontend tests for Part B.

## Not in scope
Verifying the responder's identity, signatures, deposits or payment, notifications by e-mail, negotiation or comments, changing an issued quotation, real e-mail delivery.

## Rules
New migration files only; `down` must work; no test file in the migrations folder. No new dependency (say why first and stop). No disabled RLS, no `bizflow_system` in a request. No weakened tests. Do not compare the app server's clock with the database's clock.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database and on a copy with existing data, revert and re-run, build; frontend lint, test, build. Put real command output in the report.
