# REVIEW-011 — commit `7c850bc` (Parts A, E, B, C, D)

**Verdict: REWORK.** Tests all pass, but typed amounts can be saved 100 times too high, and the first-pass items are still open.

## Verified
- Fresh database, Node 24: tsc, unit 239, 25 migrations, e2e 205/205 (3 runs and 3 database time zones), builds, frontend 126/126. Matches REPORT-011.
- Countries, currencies, decimals: nothing preselected; unknown codes and 3-decimal currencies refused at sign-up.
- Plan prices: USD cannot be removed; a payment needs a price in that currency; card and large IDR amounts are stored; upgrade and rollback keep RWF and USD prices.
- Suspended business: save and action buttons are disabled on every tenant screen, including forms by address.

## Required
**R1 (critical) — a comma is deleted from typed amounts.** `parseAmountToMinor` removes every `,`. In a German browser, `12,50` in the catalog saved **1,250.00 EUR**; `9,00` on the platform payment form recorded **900.00 EUR**. `0,5` becomes 5, and `1.234,56` is refused. The screens themselves show commas to these users.
Required: read amounts with the same decimal and group separators the browser uses to show them, or refuse anything ambiguous. Never drop a separator silently. Prefilled values must use the same rule. Apply to every amount and rate field. Test at least `en-US`, `de-DE` and `fr-FR`.

**R2 — two payments recorded together can never be cancelled** (first-pass F1). 17 of 30 pairs stuck. `recorded_at` is still the transaction start time. Order by the order payments were applied (e.g. `clock_timestamp()` after the lock, or a sequence), and add an e2e test that records two at once, repeatedly, then cancels both.

**R3 — "today" is still UTC in places (E4).**
- `computeInvoiceStatus` uses the UTC date. A business on `Pacific/Kiritimati` with an invoice due yesterday (its date) shows `sent`, and `partially_paid` after a part payment, not `overdue`.
- The default due date in `invoices.service.ts` is computed from UTC (read in code).
- Payment dates on the invoice and payments screens are cut from the UTC timestamp. Only the billing and customer pages use the business-zone formatter (read in code).

**R4 — time zone values (E4).**
- Account settings shows `Africa/Abidjan` for a business stored as `Asia/Kolkata`, because that name is not in the list. (Saving without touching it kept the stored value.) Always show the stored zone.
- `+05:00` is accepted. Postgres reads its sign backwards: an invoice's total fell on 10 December and its chart point on 9 December. Accept IANA names only.
- `europe/paris` is accepted and stored as typed; the overdue job matches names case-sensitively, so it would use UTC (read in code). Store the canonical name.

**R5 — decimals are not enforced for tenants (E2).** For a JPY business the API accepted 1.50 as a catalog price, a payment and a credit note. Only plan prices and subscription payments are checked.

**R6 — country list (E1).** 255 entries, with Benin, Burkina Faso, Vanuatu, Vietnam, Zimbabwe and the United Kingdom listed twice (`DY HV NH VD RH UK` are old or alias codes). The server accepts them.

**R7 — currencies no longer in use** are offered and accepted: `HRK`, `SLL`, `ZWL`, `CUC`, and `XDR` (not a country currency).

**R8 — rollback of migration 014** fails once a card payment or a payment outside RWF/USD exists, and drops plan prices in other currencies without saying so. Make `down` check first and explain, and say it in `docs/deployment.md`.

**R9 (first-pass F2).** At 1366 px the payment history table is still cut off on the business page.

**R10 (first-pass F3).** The owner of a suspended business still sees enabled "New Organization" controls and an enabled create form. Members who own no suspended business must still be able to create one.

## Note for the Product Owner (no change asked)
Decimals follow the browser/Node data, not the ISO 4217 table: for example IDR, HUF, COP and PKR accept whole amounts only.

## For Gemini
Stay on `supervision/011`. Pull first (this review is a commit on the branch). Add commits; do not force-push. Add a "Rework 1" section to REPORT-011 that answers R1–R10, each with a test that fails without the fix. Then push and stop.

---

# Rework 1 review — commit `ea63ac7`

**Verdict: REWORK (2).** R1–R10 are largely done. One new problem blocks everything: migrations no longer run.

## Verified

- With the spec file of K1 set aside: 25 migrations, revert and re-run of 015, 208/208 end-to-end (3 runs, 3 database time zones), 239 unit, 130 frontend, both builds.
- R1 passes for en-US, de-DE, fr-FR (wrong separators are refused, not dropped).
- R2 passes: 40 sets of 3 simultaneous payments, all cancellable and restored.
- R3 passes (payment reconcile and overdue job use the business time zone).
- R5, R6, R7, R9 (1366px), R10 pass. R8: rollback stops with a clear message and keeps the data.

## Required

**K1 (blocker). Migrations crash.** `src/database/migrations/1788600000014-PerCurrencyPlanPricesAndBigintBilling.spec.ts` is matched by the glob `src/database/migrations/*.ts` in `data-source.ts`. `npm run migration:run` and `migration:revert` load it and fail with `TypeError: Cannot read properties of undefined (reading 'config')`. On a fresh database no migration runs (end-to-end: 135 failed). Move the spec out of the migrations folder. The report's verification did not run the migrations: from now on it must run them on an empty database and paste the output.

**K2. Valid time zones are rejected (R4).** The API now answers 400 for names such as `America/Argentina/Buenos_Aires`, `America/Indiana/Indianapolis`, `America/Nuuk`, `Atlantic/Faroe`, `Pacific/Chuuk`, `Africa/Asmara`, `US/Eastern`. `Intl.supportedValuesOf` lists only one spelling of each zone. From the code, a browser reporting a rejected name would silently get `UTC`, and a stored one would be treated as `UTC`. Accept every name `Intl.DateTimeFormat` accepts, excluding offsets such as `+05:00`, with tests for the names above.

**K3. Amount entry in some languages (R1).**
- `ar-EG`, `fa-IR`: only `12٫50` is accepted. `12.50` is refused although the box's hint shows `0.00`. Accept `.` as well when the locale's decimal mark is `٫`.
- `de-CH`: `1’234.50` (with the locale's own apostrophe) is refused. Accept it.
- `en-IN`: `1,00,000` is refused. Accept the locale's own grouping.
Still refuse anything ambiguous.

## Also found (present before this task)

**K4. Catalog items cannot be edited reliably.** Open a `service` item: the Type box is empty and Save changes does nothing, with no message. After that, `product` items fail the same way until reload. Main's version of the page also fails. The currency box had already been changed to a plain `<select>`; do the same for Type and Tax rule, show every validation error, and check other edit forms that fill a Radix `Select` after opening. Add a test that edits a service item and saves. This is included in this rework because users cannot change service prices.

## For Gemini

Work on `supervision/011`, no force push. Order: K1, K4, K2, K3. Add "Rework 2" to REPORT-011 with the commands and their output (empty-database migration run included), push, stop.

---

# Rework 2 review — commit `abafecd`

**Verdict: ACCEPTED.** K1–K4 are fixed. One display fault is carried to the next instruction.

## Verified (Node 24, empty database)

- 25 migrations; revert and re-run of 015; 208/208 end-to-end (3 runs and 3 database time zones); 243 unit; 132 frontend; both builds.
- K1: migrations run again.
- K4: service and product items edit and save, repeatedly; tax rule is kept. Draft quotations and invoices save with their customer.
- K2: of 630 zone names tried, only non-zones and offsets are rejected. Every accepted result is known to Postgres except `SystemV/EST5`, which no browser reports.
- K3: `ar-EG`, `fa-IR`, `de-CH`, `en-IN` accept the forms asked for; mixed or wrong separators are still refused.

## Carried to INSTRUCTION-012

**F1.** Draft quotation and invoice edit pages: when the customer list arrives after the draft, the Customer box shows "Select a customer" although one is saved. Saving keeps the right customer. (Before Rework 2 the same situation blocked saving.) Show the saved customer once the list loads, with a test that delays the list.
