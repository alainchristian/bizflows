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
