# REVIEW-016 — Show new customer answers on the dashboard

Branch `supervision/016` at `43ffc4c`. **Verdict: ACCEPTED.**

## Checks run by the supervisor
- Backend tsc, 253 unit tests, 231 e2e x3 and x3 database time zones, migration 019 revert and re-run, build; frontend 165 tests and build: pass.
- Running app, 23 answers: 20 returned newest first, count 23. Six marks at once: one seen time, status and response fields unchanged. "Mark all" leaves a later answer new. 409 for unanswered, 400 for bad ids, 404 across businesses, 403 for a foreign business header, no stuck transactions.
- Browser, 375 px and desktop, light and dark: long name and reason wrap, no overflow; new answer appears on window focus; opening a quotation keeps it new; keyboard marking works; empty state has no buttons; no page errors.

## Noted, not required
- Two answers arriving within milliseconds: one that commits after the list loaded but carries an earlier time than the newest row shown would be cleared by "Mark all as seen" without being shown.
- `QuotationsService` takes `MembershipsService` and `TenantContextStore` as `@Optional()`. A wiring mistake would silently hide the buttons instead of failing at startup.
- The list query joins the CRM `customers` table directly; CLAUDE.md rule 1 asks modules to go through each other's services.
