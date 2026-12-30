# INSTRUCTION-012 — Customers you can add and correct

Branch: `supervision/012`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-012.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
Today a customer can only be created by converting a lead, and neither a customer nor a lead can be edited. A quotation or invoice cannot be sent to a customer with no e-mail address, so a missing or mistyped address blocks the sale for good.

## Part A — draft edit pages (REVIEW-011 F1)
On the quotation and invoice edit pages, the Customer box must show the saved customer even when the customer list arrives after the draft. Test with a delayed list, for both pages. Do the same for any other box on these pages whose options load separately, including the line-item picker.

## Part B — add and edit customers
- `POST /crm/customers` and `PATCH /crm/customers/:id`, permission `CRM_CUSTOMERS_MANAGE`.
- Fields: name (required, trimmed, not blank), e-mail (optional, valid), phone (optional). E-mail and phone can be cleared. Unknown fields are refused, including organization, id and lead link.
- Each create and change writes an audit log with old and new values.
- Screens: "New customer" on the customers page, "Edit" on the customer page. Errors are shown next to the field.
- When sending fails because the customer has no e-mail, the quotation or invoice page says so and links to that customer.
- PDFs already issued are not regenerated or changed by a customer edit.

## Part C — edit leads
`PATCH /crm/leads/:id`, the same fields as when creating a lead, with an audit log. A converted lead cannot be edited (409): its customer is edited instead. "Edit" on the leads screen.

## For every new route
Refused for another business's record (404), for a role without the permission (403) and for a suspended business (403 `ORGANIZATION_SUSPENDED`). Buttons follow the same shared rules for permission and suspension as the rest of the app.

## Not in scope
Deleting or archiving customers or leads, merging duplicates, import from a file, issuing a document without e-mail, real e-mail delivery, changes to plan limits.

## Rules
No new dependency (say why first and stop). No disabled RLS. No weakened tests. A migration should not be needed; if you add one, it is a new file with a working `down`, and no test file goes in the migrations folder.
e2e tests for every rule in B and C; frontend tests for A, B and C.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database, build; frontend lint, test, build. Put real command output in the report.
