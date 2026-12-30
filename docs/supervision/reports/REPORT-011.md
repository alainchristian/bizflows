# REPORT-011

- **Branch**: `supervision/011` (branched from `main` at `a265a02`)
- **Order completed & pushed**: A -> E -> B -> C -> D -> Report
- **Dummy emails**: Kept as-is (`REVIEW-010` E1/E2 not started).
- **Dependencies**: No new npm packages added.
- **Existing migrations**: Untouched. Two new migrations added with verified `down()` paths.

## Commits on `supervision/011`

| Commit | Part | Summary |
| --- | --- | --- |
| `df08f6d` | Part A | `docs: fix new-server restore role and database steps (REVIEW-010 G1, G2)` |
| `980ceee` | Part E1 | `feat(intl): support all ISO 3166 countries and ISO 4217 <=2-decimal currencies (E1)` |
| `29c6afc` | Part E2–E3 | `feat(intl): unify currency decimal formatting/parsing and per-currency totals (E2, E3)` |
| `ac7c811` | Part E4 | `feat(worldwide): business IANA time zone for overdue, reports, PDFs, and UI (E4)` |
| `3f4e5df` | Part E5 | `feat(worldwide): per-currency plan_prices, bigint billing amounts, and card method (E5)` |
| `3a9b61e` | Part B | `feat: allow cancelling the latest subscription payment with rollback and audit (Part B)` |
| `356daa3` | Part C | `feat: disable mutating controls across tenant screens when business is suspended (Part C)` |
| `160b679` | Part D | `feat: add platform overview figures endpoint and UI (Part D)` |
| `9f4f8fb` | Verification | `fix(intl): guard formatMoney and formatCsvMoney against empty currency code` |
| `c16cf48` | Verification | `fix(frontend): use native selects for large intl lists, fix AccountPage role destructuring, and raise vitest timeout` |

---

## Part A — Restore guide fixes (REVIEW-010 G1, G2)

- Updated `docs/deployment.md` so new-server restores:
  - Create the source-named admin/migration role (e.g. `bizflow`) alongside `bizflow_app`, `bizflow_system`, and `bizflow_platform` before `pg_restore` replays `ALTER DEFAULT PRIVILEGES FOR ROLE bizflow` (G2).
  - Connect to the built-in `postgres` database when creating the new empty target database `bizflow_restored` (G1).
- Verified the updated steps end-to-end on a brand-new `initdb` PostgreSQL 16 cluster (port `55432`): `pg_dump` exit 0, `CREATE ROLE` x4, `CREATE DATABASE bizflow_restored`, `pg_restore --no-owner --single-transaction` exit 0, `npm run db:set-role-passwords` succeeded, exact permission query matched, and `bizflow_app` received `ERROR: permission denied for table platform_users`.
- In Part E5, updated the permission verification query and expected output in `docs/deployment.md` to include `plan_prices` (13 rows total: `bizflow_app: SELECT`, `bizflow_system: SELECT`, `bizflow_platform: DELETE, INSERT, SELECT, UPDATE`).

---

## Part E — Worldwide use

### E1 — Countries and currencies
- Single backend reference module (`backend/src/common/intl/reference-data.ts`) and frontend module (`frontend/src/lib/intl.ts`) deriving all ISO 3166-1 alpha-2 countries (via `Intl.DisplayNames`, excluding non-country/deprecated CLDR region codes) and all ISO 4217 currencies with `<= 2` decimals (via `Intl.supportedValuesOf('currency')` + `Intl.NumberFormat`).
- Custom `class-validator` decorators (`@IsValidCountryCode()`, `@IsSupportedCurrencyCode()`, `@IsValidIanaTimezone()`) reject unknown country codes, unknown or `>2`-decimal currency codes, and invalid time zones on organization creation, catalog items, quotations, invoices, plan prices, and subscription payments.
- Country and currency selectors have nothing preselected.

### E2 — Shared money formatting & excluded `>2`-decimal currencies
- Shared `formatMoney` / `formatCsvMoney` (backend) and `formatMoney` / `parseAmountToMinor` / `formatAmountInput` (frontend) use each currency's own decimal places from `Intl.NumberFormat` (0 decimals for currencies like `JPY`, `RWF`, `KRW`, `UGX`, `VND`, `IDR`; 2 decimals for currencies like `USD`, `EUR`, `GBP`, `BRL`).
- Zero-decimal currencies accept whole amounts only (fractional input rejected in UI and backend validation).
- Browser-locale formatting used on screens (removed hard-coded `'en-US'` and hard-coded `'RWF'` formatting).
- **Currencies excluded because they have more than 2 decimal places** (6 ISO 4217 currencies in Node 24 ICU):
  - `BHD` (Bahraini Dinar — 3 decimals)
  - `JOD` (Jordanian Dinar — 3 decimals)
  - `KWD` (Kuwaiti Dinar — 3 decimals)
  - `LYD` (Libyan Dinar — 3 decimals)
  - `OMR` (Omani Rial — 3 decimals)
  - `TND` (Tunisian Dinar — 3 decimals)

### E3 — Never adding different currencies (checked places)
Every place that aggregates or displays totals across rows was audited:
1. `frontend/src/pages/invoicing/InvoicesPage.tsx` — Metric strip totals (Invoiced, Paid, Balance due) grouped per currency via `formatTotalsByCurrency`; no first-row currency assumption.
2. `frontend/src/pages/quotations/QuotationsPage.tsx` — Metric strip totals grouped per currency via `formatTotalsByCurrency`.
3. `frontend/src/pages/payments/PaymentsPage.tsx` — Metric strip completed and refunded totals grouped per currency via `formatTotalsByCurrency`.
4. `frontend/src/pages/OverviewPage.tsx` — `OwnerAdminDashboard` scopes all figures to a single selected `displayedCurrency`; `MemberDashboard` removed `allInvoices[0]?.currencyCode ?? 'USD'` and formats totals per currency via `formatTotalsByCurrency`.
5. `frontend/src/pages/reports/ReportsPage.tsx` & `backend/src/reports/repositories/reports.repository.ts` — Every report query filters by a single `currencyCode` and returns `availableCurrencies`.
6. `backend/src/invoicing/invoices.service.ts` & `backend/src/sales/quotations/quotations.service.ts` — Reject catalog items whose currency differs from the invoice or quotation currency.
7. `backend/src/platform/platform-overview.service.ts` & `frontend/src/platform/PlatformOverviewPage.tsx` — 12-month subscription revenue is grouped per currency and never summed across currencies.

### E4 — Business IANA time zone
- Suggested from the browser (`getBrowserTimezone()`) at organization creation (`CreateOrganizationPage.tsx`), editable by the organization owner in Account settings (`AccountPage.tsx`, disabled for non-owners), validated server-side (`@IsValidIanaTimezone()`), and enforced owner-only in `OrganizationsService.updateCurrentOrganizationSettings`.
- `OverdueInvoicesService.run()` computes each business's local "today" using `COALESCE((SELECT name FROM pg_timezone_names WHERE name = o.timezone LIMIT 1), 'UTC')` so invalid stored values fall back safely to UTC.
- `ReportsService`, `ReportsRepository`, and `ReportsExportService` resolve preset periods, `asOf` dates, day/week/month/year SQL `DATE_TRUNC` buckets, and CSV dates in the business's time zone (`normalizeTimezoneOrUtc`).
- Invoice and quotation PDFs (`invoice-pdf.builder.ts`, `quotation-pdf.builder.ts`) render issued dates in the business's time zone.
- Monthly plan invoice limits (`OrganizationsService.assertCanCreateInvoice` & `getCurrentOrganizationBilling`) remain strictly on UTC months.
- Tested in `reference-data.spec.ts`, `reports.service.spec.ts`, and `worldwide.e2e-spec.ts` across UTC, `Asia/Tokyo` (ahead), `America/New_York` (behind + spring-forward 23-hour day `2026-03-08` and fall-back 25-hour day `2026-11-01`), and an invalid stored timezone (`Broken/Zone`) behaving as UTC.

### E5 — Per-currency plan prices, `bigint` billing amounts, and `card` method
- Added migration `1788600000014-PerCurrencyPlanPricesAndBigintBilling.ts`:
  - Created `plan_prices(plan_code, currency, monthly_price bigint, updated_at)` and migrated existing `plans.monthly_price_usd` (always present for every plan) and non-null `plans.monthly_price_rwf` without loss before dropping the old columns.
  - Upgraded `subscription_payments.amount` to `bigint`, replaced `currency IN ('RWF','USD')` with `currency ~ '^[A-Z]{3}$'`, and added `'card'` to `subscription_payment_method_enum`.
  - Explicitly revoked default grants on `plan_prices` from `PUBLIC`, `bizflow_app`, and `bizflow_system`; granted `SELECT` only to `bizflow_app` and `bizflow_system`, and `SELECT, INSERT, UPDATE, DELETE` to `bizflow_platform`.
- Updated `PlatformPlansService`, `PlatformOrganizationsService`, `OrganizationsService.getCurrentOrganizationBilling`, `PlatformPlansPage.tsx`, `PlatformOrganizationDetailPage.tsx`, and `BillingPage.tsx`:
  - Platform owner can add/update/remove any supported currency on a plan while USD is always present and cannot be removed.
  - Recording a subscription payment requires a configured price for `(planCode, currency)`, supports `bigint` amounts (tested with `10_000_000_000` IDR minor units > 32-bit INT max) and `'card'` payment method, with no RWF default and neutral reference wording.
  - Tenant Billing page displays each plan's price in the business's currency when configured, otherwise USD.

---

## Part B — Cancel a subscription payment recorded by mistake

- Added migration `1788600000015-AddSubscriptionPaymentCancellation.ts` storing `previous_plan_code`, `previous_paid_until`, `previous_free_chosen_at`, `cancelled_at`, `cancelled_by_platform_user_id`, and `cancellation_reason`, replacing the unique reference index with a partial unique index (`WHERE cancelled_at IS NULL`), updating the append-only trigger to allow only one-time cancellation marking, and granting column-scoped `UPDATE` on the 3 cancellation columns to `bizflow_platform`.
- Added `POST /api/v1/platform/organizations/:id/payments/:paymentId/cancel` requiring a reason (3–500 chars), refusing non-latest, already-cancelled, legacy (no recorded previous state), or post-change payments (`409`), restoring previous subscription state atomically under `FOR UPDATE`, writing `platform.subscription_payment_cancelled` audit log, and allowing reference reuse.
- Updated `PlatformOrganizationDetailPage.tsx` with "Cancelled" badge/reason and a "Cancel payment" button + confirmation modal on the latest active payment only.
- Verified in `subscription-payment-cancel.e2e-spec.ts` (including concurrent cancel-vs-cancel and cancel-vs-payment serialization, and `bizflow_app`/`bizflow_system` denial), `platform-organizations.e2e-spec.ts` (T1 privilege audit), and `PlatformPlansAndPayments.test.tsx`.

---

## Part C — Suspended businesses: no dead buttons

- Added shared `useOrganizationWriteAccess()` hook (`frontend/src/features/organizations/use-organization-write-access.ts`) and `<SuspendedReadOnlyNotice />` banner component.
- Disabled all mutating controls across tenant screens when `organization.status === 'suspended'` while keeping viewing, PDF download, CSV export, and logout enabled:
  - `AppLayout.tsx` & `CommandPalette.tsx` (disabled mutating quick actions)
  - `OverviewPage.tsx` (New invoice, New quotation)
  - `InvoicesPage.tsx`, `InvoiceBuilderPage.tsx`, `InvoiceDetailPage.tsx` (New invoice, Edit, Send, Record payment, Issue credit note, Void; Download PDF stays enabled)
  - `QuotationsPage.tsx`, `QuotationBuilderPage.tsx`, `QuotationDetailPage.tsx` (New quotation, Edit, Send, Accept, Reject, Convert to invoice; Download PDF stays enabled)
  - `PaymentsPage.tsx` (Record payment, Refund)
  - `LeadsPage.tsx`, `CustomerDetailPage.tsx` (New lead, Convert to customer, Add note, Add contact)
  - `CatalogPage.tsx` (New item, Edit, Deactivate/Activate)
  - `TaxRulesPage.tsx` (New tax rule, Edit, Deactivate/Activate)
  - `TeamPage.tsx` (Invite member, Change role, Remove member, Revoke invitation)
  - `AccountPage.tsx` (Invoice prefix, Date format, Business time zone, Tax-inclusive checkbox, Save settings; Log out stays enabled)
  - `BillingPage.tsx` (Switch to Free)
- Verified in `frontend/src/features/organizations/SuspendedControls.test.tsx` (4/4 tests passing).

---

## Part D — Platform overview figures

- Shared SQL expressions `buildSubscriptionStateSql` and `buildEffectivePlanSql` in `backend/src/common/subscription-state.ts`.
- Added `GET /api/v1/platform/overview` (`PlatformOverviewController` + `PlatformOverviewService`) returning:
  - Organization counts by subscription state (`trialing`, `active`, `free`, `expired`), effective plan (`free`, `starter`, `business`), and suspended count.
  - Last 12 UTC months of recorded subscription payments grouped by currency, excluding cancelled payments and payments older than 12 months.
  - Active/trialing businesses expiring within the next 14 days, ordered soonest first, linking to `/platform/organizations/:id`.
- Updated `PlatformOverviewPage.tsx` and verified in `platform-overview.e2e-spec.ts`, `PlatformOverviewPage.test.tsx`, and `PlatformShell.test.tsx`.

---

## Migrations added

1. `backend/src/database/migrations/1788600000014-PerCurrencyPlanPricesAndBigintBilling.ts`
2. `backend/src/database/migrations/1788600000015-AddSubscriptionPaymentCancellation.ts`

---

## Verification command output

### Backend lint, typecheck, unit tests, build, and migration revert/re-run

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 42ms on 291 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(exit code 0)

=== BACKEND UNIT ===
 Test Files  26 passed (26)
      Tests  239 passed (239)
   Duration  16.57s

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
(exit code 0)

=== MIGRATION REVERT 015 ===
Migration AddSubscriptionPaymentCancellation1788600000015 has been reverted successfully.

=== MIGRATION REVERT 014 ===
Migration PerCurrencyPlanPricesAndBigintBilling1788600000014 has been reverted successfully.

=== MIGRATION RUN 014+015 ===
Migration PerCurrencyPlanPricesAndBigintBilling1788600000014 has been executed successfully.
Migration AddSubscriptionPaymentCancellation1788600000015 has been executed successfully.
```

### Backend e2e suite (`npm run test:e2e` x3 consecutive runs)

```text
=== E2E RUN 1 ===
 Test Files  25 passed (25)
      Tests  205 passed (205)
   Duration  148.01s

=== E2E RUN 2 ===
 Test Files  25 passed (25)
      Tests  205 passed (205)
   Duration  108.67s

=== E2E RUN 3 ===
 Test Files  25 passed (25)
      Tests  205 passed (205)
   Duration  148.74s
```

### Frontend lint, unit tests, and build

```text
=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 380ms on 133 files with 116 rules using 8 threads.

=== FRONTEND TEST ===
 Test Files  36 passed (36)
      Tests  126 passed (126)
   Duration  60.32s

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 18.98s
```
