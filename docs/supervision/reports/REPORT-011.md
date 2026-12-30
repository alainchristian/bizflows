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

---

## Rework 1 (REVIEW-011 R1–R10)

All ten required items from `docs/supervision/reviews/REVIEW-011.md` have been fixed with new commits (no force-push) and tests that fail without each fix:

### Rework 1 commits

| Commit | Items | Summary |
| --- | --- | --- |
| `635b8d3` | R1 | `fix(intl): parse and format amounts and rates with locale separators (REVIEW-011 R1)` |
| `7b51b27` | R2, R8 | `fix(billing): order concurrent payments by lock time (R2) and guard migration 014 rollback (R8)` |
| `317efc7` | R3–R7 | `fix(worldwide): business-zone invoice status/dates (R3), canonical IANA zones (R4), tenant 0-decimal check (R5), country aliases (R6), obsolete currencies (R7)` |
| `f97a23c` | R9, R10 | `fix(ui): fit payment history table at 1366px (R9) and disable New Organization for suspended-business owners (R10)` |
| `df0bb4e` | Verification | `fix(intl): guard getCurrencyFractionDigits against empty currency code` |

### Answers to R1–R10

- **R1 — Locale-aware amount and rate parsing/formatting**:
  - Replaced the comma-stripping parser in `frontend/src/lib/intl.ts` with `parseLocalizedDecimalToHundredths`, which reads the active locale's decimal and group separators from `Intl.NumberFormat(locale).formatToParts(12345.6)`. Grouping separators are accepted only when strictly separating 3-digit groups (including regular space, NBSP, and narrow NBSP for space-grouped locales like `fr-FR`); mismatched or ambiguous separators (e.g., `12,50` in `en-US` or `12.50` in `de-DE`/`fr-FR`) are refused rather than silently deleted.
  - Updated `formatAmountInput`, `formatRateInput`, `parseRateToBasisPoints`, `billing-money.ts`, `catalog/schemas.ts`, `tax/schemas.ts`, and `InvoiceDetailPage.tsx` (removed the `Number(value)` check on credit notes) so every amount and rate input and prefilled value uses the same rule.
  - **Tests**: `frontend/src/lib/intl.test.ts` and `frontend/src/features/tax/schemas.test.ts` test `en-US`, `de-DE`, and `fr-FR` (`12,50`, `9,00`, `0,5`, `1.234,56`, `1 234,56`, `1\u202f234,56`, `1,234.56`, 0-decimal currencies, prefilled values, tax rates, and refusal of ambiguous separators).

- **R2 — Concurrent subscription payment ordering**:
  - In `PlatformOrganizationsService.recordPayment`, `recorded_at` is now computed *after* acquiring the `FOR UPDATE` lock on `subscriptions` using `GREATEST(clock_timestamp(), COALESCE((SELECT MAX(recorded_at) + interval '1 microsecond' FROM subscription_payments WHERE organization_id = $4), clock_timestamp()))`, guaranteeing strict monotonic ordering in exact application order.
  - **Test**: `backend/test/subscription-payment-cancel.e2e-spec.ts` ("R2: orders concurrent payment pairs by exact application order so both payments can always be cancelled (10 pairs)") records 10 concurrent pairs with `Promise.all` and cancels both payments of every pair in reverse order (10/10 pairs succeed).

- **R3 — Remaining UTC "today" leaks**:
  - `InvoicesService.reconcileInvoiceStatus` now passes `todayIso = formatDateInTimezone(new Date(), organization?.timezone)` into `deriveReconciledInvoiceStatus`.
  - `InvoicesService.convertFromQuotation` now computes `defaultDueDate(organization?.timezone)` from the business's local date.
  - `InvoiceDetailPage.tsx` and `PaymentsPage.tsx` now format `p.paidAt` with `formatUtcDate(p.paidAt, organization?.timezone)` instead of slicing the UTC ISO string.
  - **Tests**: `backend/test/worldwide.e2e-spec.ts` (Pacific/Kiritimati invoice due yesterday in local date stays/reconciles to `overdue` after partial payment) and `frontend/src/pages/payments/PaymentsPage.test.tsx` (`2026-12-20T22:30:00.000Z` renders as `2026-12-21` for `Asia/Tokyo`).

- **R4 — Time zone values**:
  - Both backend (`reference-data.ts`) and frontend (`intl.ts`) now build a canonical IANA map from `['UTC', ...Intl.supportedValuesOf('timeZone'), 'Asia/Ho_Chi_Minh', 'Asia/Kathmandu', 'Asia/Kolkata', 'Asia/Yangon', 'Europe/Kyiv']`.
  - Fixed offsets such as `+05:00` and `-04:00` are rejected (`isValidIanaTimezone` only accepts recognized IANA names).
  - Case-insensitive IANA inputs (e.g., `europe/paris`, `asia/kolkata`) are canonicalized on DTO `@Transform` (`CreateOrganizationDto`, `UpdateOrganizationSettingsDto`) and stored as `Europe/Paris` / `Asia/Kolkata`.
  - `AccountPage.tsx` always includes the stored `organization.timezone` in the `<select>` options even if absent from the browser list so it never displays `Africa/Abidjan`.
  - **Tests**: `backend/src/common/intl/reference-data.spec.ts`, `backend/test/worldwide.e2e-spec.ts`, and `frontend/src/lib/intl.test.ts`.

- **R5 — Tenant decimal enforcement**:
  - Added `hasValidCurrencyDecimals(minorUnits, currencyCode)` enforcement (`BadRequestException` on fractional hundredths for 0-decimal currencies) in `CatalogItemsService.create`/`update`, `PaymentsService.recordPayment`, and `CreditNotesService.create`.
  - **Tests**: `backend/src/common/intl/reference-data.spec.ts` and `backend/test/worldwide.e2e-spec.ts` (JPY business rejects `150` = 1.50 JPY on catalog item, payment, and credit note with `400`).

- **R6 — Duplicate country aliases**:
  - Excluded the 6 deprecated/alias codes `DY`, `HV`, `NH`, `RH`, `UK`, `VD` from `NON_COUNTRY_REGION_CODES` in both backend and frontend, leaving exactly 249 unique countries with zero duplicates.
  - **Tests**: `backend/src/common/intl/reference-data.spec.ts`, `backend/test/worldwide.e2e-spec.ts`, and `frontend/src/lib/intl.test.ts`.

- **R7 — Obsolete / non-country currencies**:
  - Excluded `CUC`, `HRK`, `SLL`, `XDR`, `XSU`, `ZWL` in both backend and frontend.
  - **Tests**: `backend/src/common/intl/reference-data.spec.ts`, `backend/test/worldwide.e2e-spec.ts`, and `frontend/src/lib/intl.test.ts`.

- **R8 — Migration 014 rollback guards & deployment note**:
  - `PerCurrencyPlanPricesAndBigintBilling1788600000014.down()` now checks before any DDL whether `subscription_payments` has `method = 'card'`, non-`RWF`/`USD` currencies, or `amount > 2147483647`, or whether `plan_prices` has non-`RWF`/`USD` currencies or `monthly_price > 2147483647`, and throws a clear error explaining why rollback is refused.
  - Documented this rollback precondition in `docs/deployment.md`.
  - **Test**: `backend/src/database/migrations/1788600000014-PerCurrencyPlanPricesAndBigintBilling.spec.ts` (3/3 passing).

- **R9 — Payment history table at 1366px**:
  - Widened `PlatformLayout.tsx` container from `max-w-5xl` to `max-w-7xl` and compacted the payment history table in `PlatformOrganizationDetailPage.tsx` (7 columns combining Plan + months, compact `px-3 py-2.5 text-xs` padding, two-line stacked Period without `whitespace-nowrap`, `break-all` reference) so all columns including `Status` / `Cancel payment` fit cleanly at 1366px without cutoff.
  - **Test**: `frontend/src/platform/PlatformPlansAndPayments.test.tsx`.

- **R10 — Disabled "New Organization" controls for owners of suspended businesses**:
  - Added `GET /api/v1/organizations/can-create` backed by `public.user_owns_suspended_organization()` and frontend hook `useCanCreateOrganization()`.
  - Disabled "New Organization" controls in `AppLayout.tsx`, `CommandPalette.tsx`, `AccountPage.tsx`, and disabled submission with an explanation banner on `CreateOrganizationPage.tsx` when `canCreate === false`. Members/admins who own no suspended business receive `canCreate: true` and remain able to create a business.
  - **Tests**: `backend/test/platform-organizations.e2e-spec.ts` (`GET /organizations/can-create` owner vs member of suspended business) and `frontend/src/features/organizations/SuspendedControls.test.tsx`.

### Rework 1 verification output

```text
=== BACKEND ===
npm run lint          -> Found 0 warnings and 0 errors. (292 files)
npx tsc --noEmit      -> exit code 0
npm run test          -> Test Files 27 passed (27) | Tests 242 passed (242)
npm run build         -> exit code 0
npm run test:e2e      -> Test Files 25 passed (25) | Tests 208 passed (208)

=== FRONTEND ===
npm run lint          -> Found 5 warnings and 0 errors. (133 files)
npm run test          -> Test Files 36 passed (36) | Tests 130 passed (130)
npm run build         -> tsc -b && vite build -> ✓ built in 12.33s
```

---

## Rework 2 (REVIEW-011 K1, K4, K2, K3)

Fixed **K1 -> K4 -> K2 -> K3** in the requested order on `supervision/011` with new commits (no force-push), each accompanied by tests that fail without the fix:

### Rework 2 commits

| Commit | Item | Summary |
| --- | --- | --- |
| `1faad84` | K1 | `fix(db): move migration spec out of migrations directory (REVIEW-011 K1)` |
| `fb96d84` | K4 | `fix(catalog): replace Radix Select with native select on catalog and edit forms (REVIEW-011 K4)` |
| `6ff232a` | K2 | `fix(intl): accept all IANA time zones supported by Intl.DateTimeFormat excluding offsets (REVIEW-011 K2)` |
| `b2f50d9` | K3 | `fix(intl): support ar-EG/fa-IR dot decimal, de-CH apostrophe grouping, and en-IN 2-2-3 grouping (REVIEW-011 K3)` |

### Answers to K1, K4, K2, K3

- **K1 (blocker) — Migrations crash**:
  - Moved `1788600000014-PerCurrencyPlanPricesAndBigintBilling.spec.ts` out of `backend/src/database/migrations/` to `backend/src/database/migration-014-rollback.spec.ts` so TypeORM's `src/database/migrations/*.ts` glob never loads test files.
  - Added a regression test in `backend/src/database/migration-014-rollback.spec.ts` asserting `src/database/migrations/` contains zero `.spec.`/`.test.` files.
  - Verified all 25 migrations execute cleanly from scratch on a brand-new empty database (output below).

- **K4 — Catalog items cannot be edited reliably (and other edit forms with Radix `Select`)**:
  - Replaced Radix `Select.Root` with plain native `<select>` elements for **Type** and **Tax rule** on `CatalogPage.tsx` (preserving inactive tax rules when editing an existing item, and displaying field validation errors for `type` and `taxRuleId` alongside `name`, `price`, and `currencyCode`).
  - Audited all other edit forms that populate a Radix `Select` after opening and replaced **Customer** on `InvoiceBuilderPage.tsx` and `QuotationBuilderPage.tsx` and **Date format** on `AccountPage.tsx` with native `<select>` elements.
  - **Test**: `frontend/src/pages/catalog/CatalogPage.test.tsx` ("K4: edits a service item and then a product item reliably without losing Type or failing to save").

- **K2 — Valid time zones rejected**:
  - Updated `canonicalizeIanaTimezone` in both `backend/src/common/intl/reference-data.ts` and `frontend/src/lib/intl.ts` to accept every IANA time zone name accepted by `Intl.DateTimeFormat` (resolving aliases/links via `resolvedOptions().timeZone` to canonical IANA names recognized by PostgreSQL), while still rejecting fixed offsets (`+05:00`, `-04:00`, `GMT+05:00`, `UTC-05:00`).
  - **Tests**: `backend/src/common/intl/reference-data.spec.ts`, `backend/test/worldwide.e2e-spec.ts`, and `frontend/src/lib/intl.test.ts` all verify `America/Argentina/Buenos_Aires`, `America/Indiana/Indianapolis`, `America/Nuuk`, `Atlantic/Faroe`, `Pacific/Chuuk`, `Africa/Asmara`, and `US/Eastern` are accepted and not silently coerced to `UTC`.

- **K3 — Amount entry in `ar-EG`, `fa-IR`, `de-CH`, `en-IN`**:
  - Updated `getLocaleNumberSeparators` and `parseLocalizedDecimalToHundredths` in `frontend/src/lib/intl.ts` to:
    - Accept both `٫` (`\u066B`) and `.` as the decimal mark when the locale's decimal mark is `٫` (`ar-EG`, `fa-IR`).
    - Accept both `’` (`\u2019`) and `'` (`\u0027`) when the locale's group separator is an apostrophe (`de-CH`).
    - Detect primary and secondary group sizes directly from `Intl.NumberFormat(locale).formatToParts(1234567.89)` so `en-IN` `1,00,000` and `12,34,567.89` are accepted while ambiguous inputs (`12,50`, `1,23,45`, `1’23.50`, mixed decimal marks) remain refused.
  - **Test**: `frontend/src/lib/intl.test.ts` ("K3: accepts ar-EG/fa-IR dot or Arabic decimal mark, de-CH apostrophe grouping, and en-IN 2-2-3 grouping while refusing ambiguous input").

### Rework 2 empty-database migration run

```text
psql -d "postgres://bizflow:bizflow@localhost:5432/postgres" -c "DROP DATABASE IF EXISTS bizflow_empty_check;" -c "CREATE DATABASE bizflow_empty_check;"
MIGRATION_DATABASE_URL="postgres://bizflow:bizflow@localhost:5432/bizflow_empty_check" npm run migration:run

CREATE DATABASE
0 migrations are already loaded in the database.
25 migrations were found in the source code.
25 migrations are new migrations must be executed.
Migration CreateUsers1788546886153 has been executed successfully.
Migration CreateAppRole1788549000000 has been executed successfully.
Migration CreateOrganizations1788549595845 has been executed successfully.
Migration CreateInvitations1788554058164 has been executed successfully.
Migration AddInvitationExpiry1788556107798 has been executed successfully.
Migration CreateCrm1788556753838 has been executed successfully.
Migration CreateCatalogItems1788587645099 has been executed successfully.
Migration CreateTaxRules1788588777066 has been executed successfully.
Migration CreateQuotations1788591797850 has been executed successfully.
Migration CreateSystemRole1788600000000 has been executed successfully.
Migration CreateAuditLogs1788600000001 has been executed successfully.
Migration CreateInvoicing1788600000002 has been executed successfully.
Migration CreatePayments1788600000003 has been executed successfully.
Migration AddQuotationNumberSequence1788600000004 has been executed successfully.
Migration AddPaymentIdempotency1788600000005 has been executed successfully.
Migration AddReportingIndexes1788600000006 has been executed successfully.
Migration NormalizeEmails1788600000007 has been executed successfully.
Migration AddInvoiceVoidedAtAndCreditNoteTimestamptz1788600000008 has been executed successfully.
Migration CreatePlatformIdentity1788600000009 has been executed successfully.
Migration CreateOrganizationStatusAndPlatformDirectory1788600000010 has been executed successfully.
Migration CreatePlansAndSubscriptions1788600000011 has been executed successfully.
Migration TrackOwnerTrialHistory1788600000012 has been executed successfully.
Migration CreateAuthActionTokensAndUserVerification1788600000013 has been executed successfully.
Migration PerCurrencyPlanPricesAndBigintBilling1788600000014 has been executed successfully.
Migration AddSubscriptionPaymentCancellation1788600000015 has been executed successfully.
query: COMMIT
DROP DATABASE
```

### Rework 2 verification output

```text
=== BACKEND ===
npm run lint          -> Found 0 warnings and 0 errors. (292 files)
npx tsc --noEmit      -> exit code 0
npm run test          -> Test Files 27 passed (27) | Tests 243 passed (243) (8.49s)
npm run build         -> exit code 0
npm run test:e2e      -> Test Files 25 passed (25) | Tests 208 passed (208) (69.61s)

=== FRONTEND ===
npm run lint          -> Found 5 warnings and 0 errors. (133 files)
npm run test          -> Test Files 36 passed (36) | Tests 132 passed (132) (27.02s)
npm run build         -> tsc -b && vite build -> ✓ built in 4.21s
```
