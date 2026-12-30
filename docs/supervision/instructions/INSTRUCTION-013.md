# INSTRUCTION-013 — Issue a quotation or invoice without e-mail

Branch: `supervision/013`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-013.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
A PDF exists only after a document is e-mailed. A business whose customer has no address, or who prints the document or shares it through a messaging app, cannot use it.

## Part A — server
1. `POST /invoicing/invoices/:id/issue` and `POST /sales/quotations/:id/issue`: a draft becomes issued, its PDF is generated and stored, no mail is sent, and no customer e-mail is needed. Same permission as sending.
2. The stored status stays `sent`, meaning "issued". `sent_at` stays the issue date that reports use. No new status; no change to report figures.
3. Add `emailed_at` (`timestamptz`, nullable) to invoices and quotations. Set it when mail is sent. For existing sent documents, copy `sent_at`. The copy must work on a database that already holds documents of several businesses (check that row-level security does not turn it into a no-op).
4. `POST .../:id/send` keeps working on a draft (issue and e-mail together; nothing is issued if the mail fails). It now also works on an issued document that is not void (invoice) or is still `sent` (quotation): it attaches the **stored** PDF, never a new one, and updates `emailed_at`. A missing e-mail address is refused as today.
5. The issue date printed on the PDF is the day of issue in the business's time zone, not the day the draft was created.
6. Issue, send, edit and void must lock the document row (`FOR UPDATE`) and check the status after the lock. Two requests at once must never send two mails for one draft, or leave a PDF that differs from the stored lines.
7. Write an audit log for issuing and for every e-mail, for quotations too.

## Part B — screens
- Draft: two buttons, "Issue" and "Issue and email". Issuing asks for confirmation, because the document can no longer be edited.
- Issued: "Download PDF" and "Email to customer" (or "Email again"). Show "Emailed on <date>" or "Not emailed yet".
- Show the status `sent` as **Issued** everywhere it appears: lists, detail pages, customer page, dashboard, reports, filters and CSV.
- With no customer e-mail, issuing works; the e-mail buttons explain why they cannot be used and link to the customer.

## Part C — tests
e2e for each rule in Part A, including: a customer with no e-mail; re-sending attaches byte-identical PDF; another business 404; role without permission 403; suspended 403; a failing mail server leaves a draft as a draft and an issued document unchanged; simultaneous requests (issue+send, send+send, issue+edit), repeated many times. Frontend tests for Part B.

## Not in scope
Public links to documents, messaging-app integration, real e-mail delivery, changes to numbering or plan limits, REVIEW-010 E1 and E2.

## Rules
New migration files only; `down` must work; no test file in the migrations folder. No new dependency (say why first and stop). No disabled RLS. No weakened tests. If an existing test expects the label "Sent", you may change that expectation; list each one in the report.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database and on a copy with existing documents, revert and re-run, build; frontend lint, test, build. Put real command output in the report.
