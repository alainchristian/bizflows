# INSTRUCTION-014 — Secure link to share a quotation or invoice

Branch: `supervision/014`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-014.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
A customer cannot see a document without an e-mail attachment. The "Payment link" button produces `/invoices/:id`, a page behind the business's login, so a customer who receives it cannot open it. The business needs a link it can paste into WhatsApp, SMS or any other app, that works without an account.

## Part A — server
1. For an issued invoice or quotation, the business can create a share link, see it again later (to copy it), and switch it off. A document has at most one active link. A link created after switching off is different; the old one stays dead. Drafts and void invoices get no link.
2. Creating and switching off need the same permission as sending. Creating also needs a verified e-mail, as sending does. Write an audit log for both.
3. The token is at least 128 random bits from `crypto`, not derived from ids or numbers. It may be stored so the business can copy it again, but only where row-level security protects it; the lookup used by public requests matches a hash of it.
4. Public endpoints, no sign-in: one returns what the page shows, one returns the stored PDF (streamed by the API, never a new PDF). They return only: business name, customer name, document number, issue date, due or valid-until date, status, total, paid and credited amounts, balance due, currency. No ids, e-mail addresses, notes or other documents.
5. Public requests must be limited to the one business that owns the token. Do not use the `bizflow_system` connection in a request, and do not disable RLS. Explain your lookup design in the report.
6. Unknown, malformed and switched-off tokens, and links of a suspended business, all answer the same 404. A voided invoice says it is cancelled and offers no PDF and no balance. A read-only (expired) business keeps its existing links working.
7. Links have no expiry date; the business switches them off.
8. Public endpoints: rate limit per client address with their own setting (not the auth limits), `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`. The token must not appear in application logs or audit values.
9. Build the link from `APP_BASE_URL`.

## Part B — screens
- Issued invoice and quotation: "Share link" creates the link if needed and shows it with "Copy link" and "Turn off link". Turning off asks for confirmation.
- Remove the "Payment link" button and its banner. Leave the payment-link server code.
- Public page at `/d/:token`, outside the signed-in layout: works signed out and signed in, on a phone screen, in light and dark. Shows the fields of A4 and "Download PDF". No menu, no sign-in prompt. It must not send the visitor's stored login token or organization header.
- Dates use the business's time zone; status words match the app ("Issued", not "sent").

## Part C — tests
e2e, for invoices and quotations: every rule in Part A, including: another business cannot create, read or switch off a link (404); role without permission 403; unverified user 403; draft and void refused; switched-off, unknown and malformed tokens give identical responses; suspended 404; expired business still served; the public response contains exactly the listed fields; PDF bytes equal the stored file; balance follows a payment and a credit note; rate limit 429; two simultaneous creates leave one active link.
Frontend tests for Part B.

## Not in scope
Accepting or rejecting a quotation from the link, online payment, sending the link by e-mail or a messaging service, view tracking, real e-mail delivery.

## Rules
New migration files only; `down` must work; no test file in the migrations folder. No new dependency (say why first and stop). No disabled RLS. No weakened tests. Decide nothing from a comparison of the app server's clock with the database's clock.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database and on a copy with existing data, revert and re-run, build; frontend lint, test, build. Put real command output in the report.
