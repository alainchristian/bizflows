# BizFlow architecture checkpoint: platform owner vs tenant application

Audit date: 2026-12-29. Code audited: `main` at `6e6c3c1`. Read-only: no repository change was made.
**Verified** = read in code or observed running. **Recommended** = a proposal awaiting approval.

## 0. Verdict
The tenant application is real and mostly solid. The platform side does not exist at all.
Fix the defects in section 9 before building on top of them.

### Verification run (Linux, Node 22, PostgreSQL 16, Redis)
| Check | Result |
|---|---|
| Backend unit | 172/172 |
| Backend e2e | 120/121. The concurrency test fails with ECONNRESET every run (11 of 11) |
| Same test with `await app.listen(0)` added | 121/121. Harness fault; 300 parallel reads against the real server all returned 200 |
| Frontend | 52/52, build succeeds |
| Backend tsc / lint / build | clean |

The progress report states 345/345. That was not reproducible here (344/345).

## 1. Implementation status (Verified)
Exists: auth, organizations, memberships, invitations, CRM, catalog, tax, quotations, invoices,
credit notes, manual payments, audit log, overdue job, reporting API (7 endpoints).
Missing: anything platform-level; plans, subscriptions, tenant lifecycle; reporting screens
(`/reports` returns 404), CSV export, Redis report cache; expenses, tasks, notifications;
online payment provider; password reset, email verification, logout/token revocation.

## 2. Authentication and RBAC (Verified)
- One `users` table. JWT payload is `{sub, email}` (`common/types/jwt-payload.type.ts`). Stateless refresh tokens.
- Roles `owner | admin | member` live on `memberships`.
- Static role-to-permission map in `common/permissions/role-permissions.ts`.
- Guard chain `JwtAuthGuard` > `OrganizationContextGuard` > `PermissionGuard`. Sound design.
- The frontend sidebar (`layout/AppLayout.tsx`, `NAV_GROUPS`) shows every item to every role.

## 3. Tenancy (Verified)
- `organizations` is the tenant root; no status, plan or lifecycle column.
- Per-request transaction sets `app.current_user_id` and `app.current_org_id`; RLS policies use them.
- `TenantScopedRepository` adds application-level scoping.
- DB roles: `bizflow` (owner), `bizflow_app` (RLS applies), `bizflow_system` (BYPASSRLS, jobs).
- `users` has no RLS.
- Default privileges grant `bizflow_app` and `bizflow_system` full CRUD on **every future table**.
- Any registered user can create unlimited organizations (`POST /organizations`).

## 4. Frontend routing (Verified)
React Router, lazy pages, one `AppLayout` for everything signed in (`App.tsx`). One auth store,
one organization store. The structure can take a second lazy route tree and layout cleanly.

## 5. Missing platform capabilities
All twelve in the brief: dashboard, onboarding, tenant directory, plans, subscription lifecycle,
billing, revenue analytics, activation/suspension, platform users and support, platform audit,
operational monitoring (only `/health` exists), configuration and feature flags.

## 6. Recommended architecture
### Platform identity
| Option | For | Against |
|---|---|---|
| Flag or role on `users` | Least code | One bug or one SQL write promotes a tenant account; shared login and tokens |
| `platform_staff` table linked to `users` | One login per person | Platform and tenant tokens still share a trust chain |
| **Separate `platform_users` (recommended)** | No path from any tenant role to platform | Second login flow to build |

Recommended: `platform_users` with its own password hashes, JWT secret and audience,
`PlatformAuthGuard`, and static permission map (`owner`, `admin`, `support`; build only `owner` now).
The first owner is created by a command-line script. No public registration. MFA before production.

### Database boundary
- New role `bizflow_platform`: no BYPASSRLS, grants only on platform tables and the minimum
  organization metadata. No grant on invoices, payments, customers or other business tables.
- Each platform-table migration must `REVOKE ALL ... FROM bizflow_app, bizflow_system` and then
  grant back only what is needed. Without this the tenant API can write subscriptions.
- Read access to `organizations` needs its own policy `FOR SELECT TO bizflow_platform`.
  Check how it combines with the existing policy, whose subquery reads `memberships`; prove it by test.
- Platform requests use their own data source and are excluded from `TenantContextMiddleware`.

### Code boundary
`backend/src/platform/` (auth, tenants, plans, subscriptions, billing, analytics, audit) and
`frontend/src/platform/` (layout, pages, API client, auth store). One application and one repository.

### Tenant routes
Keep the existing paths (`/crm/customers`, `/catalog`). Renaming to `/customers`, `/products`
adds risk and no value now.

### Support access
Not in the first version. Later: time-limited, read-only, tenant-approved, fully audited grant.

## 7. Proposed database changes (not created)
| Table | Purpose |
|---|---|
| `platform_users` | Platform identity |
| `platform_audit_logs` | Append-only, trigger-enforced like `audit_logs` |
| `organization_accounts` | `trial, active, past_due, suspended, cancelled`; reason and dates. Separate table so tenants cannot un-suspend themselves |
| `plans`, `plan_entitlements` | Pricing and limits |
| `subscriptions`, `subscription_events` | Current state and history |
| `platform_invoices`, `platform_payments` | What tenants pay BizFlow |

Do not reuse tenant `invoices` / `payments` (CLAUDE.md rule 8). Backfill every existing
organization as `active`. Tenants get read-only, RLS-scoped access to their own subscription.

## 8. API boundaries
- `/api/v1/platform/auth/*`, `/platform/tenants`, `/platform/plans`, `/platform/subscriptions`,
  `/platform/billing`, `/platform/users`, `/platform/analytics`, `/platform/audit-logs`
- `/api/v1/subscription` (tenant, read-only, own organization)
- A tenant token must get 401 on every platform route and the reverse. Test both directions.

## 9. Security and isolation findings (Verified)
| ID | Severity | Finding |
|---|---|---|
| S1 | **Critical** | An Admin can invite a new **Owner** (201), then remove the founding Owner (200), who is locked out (403). `invite-member.dto.ts`, `team.service.ts` |
| S2 | High | CI connects as the PostgreSQL superuser (`.github/workflows/ci.yml`), so RLS is never exercised there |
| S3 | High | Role changes, removals and invitations are not audit-logged (CLAUDE.md rule 6) |
| S4 | High | No login rate limit: 60 wrong passwords, all plain 401 |
| S5 | High | DB role passwords are hard-coded in migrations, including the BYPASSRLS role. Must change before any deployment |
| S6 | Medium | Emails are case-sensitive: `Case@x` and `case@x` became two accounts |
| S7 | Medium | Invalid UUID in URL or `X-Organization-Id` returns 500 |
| S8 | Medium | No email verification, although invitations trust the email address |

Suspension must be enforced in `OrganizationContextGuard`, invitation acceptance and jobs.
No universal bypass is needed anywhere.

## 10. UI/UX
- Platform: dark sidebar, "BizFlow Platform" label, separate `/platform/login` (TalentPros image as direction).
  First cards: active, trial and suspended tenants, new this month. MRR and churn only once billing data exists.
- Tenant: ProlificCRM image as direction for cards, revenue chart, recent invoices and activity.
  Do not add menu items for modules that do not exist (deals, projects, purchases, expenses, accounts).
  Use BizFlow's own identity; take layout ideas, do not copy either product.
- Hide navigation by permission (the API remains the enforcement).
- Format money per currency with thousands separators. Today RWF shows as `40000.00`.

## 11. Impact on Step 11 reporting
Tenant reporting (revenue, collections, receivables, customers, taxes) and platform reporting
(tenant growth, subscription revenue, churn, usage) stay in separate modules and queries.
Verified: the Step 11B endpoints are strictly tenant-level (class guards plus `organization_id`
filters). No structural change is needed for the platform work. Correctness items to fix first:

| ID | Finding (Verified by running) |
|---|---|
| R1 | Dashboard counts **draft** invoices as billed and outstanding (39,000 shown, 37,000 of it drafts). `pages/OverviewPage.tsx` |
| R2 | `asOf` is not historical: `asOf=2020-01-01` returns an invoice created today |
| R3 | A full credit note leaves the invoice outstanding. Documented as deferred, but wrong for a real business |

Product gaps also seen: an invoice cannot be issued if the customer has no email; the
"payment link" points to the signed-in app, so the customer cannot use it.

## 12. Sequence
1. **001** Security and trust fixes (S1, S2, S3, S4, S6, S7, R1, failing test)
2. **002** Reporting and credit-note correctness (R2, R3)
3. **003** Platform identity, database role, platform audit, `/platform` shell
4. **004** Tenant directory, lifecycle, suspension
5. **005** Plans, subscriptions, entitlements
6. **006** Manual platform billing and platform analytics
7. Then Step 11D screens and 11E export. Defer 11C caching until a query is measurably slow
8. Production readiness: password reset, email verification, secrets, backups, hosting

## 13. Risks
- Retro-fitting lifecycle onto existing organizations: backfill and test on a copy of the database.
- New tables inherit tenant-role privileges (section 3): test the revokes.
- Money is stored as amount x 100 for all currencies. Settle the rule for zero-decimal currencies
  such as RWF before real data or a payment gateway.
- Check which payment gateway can actually serve your country before designing around one.
- The progress report lists uncommitted changes in `InvoicesPage.tsx` and `QuotationsPage.tsx`
  on the development machine. They are not in the audited code.

## Decisions for the Product Owner
1. Separate platform accounts (recommended), or one login with a platform flag?
2. A suspended tenant: read-only with export (recommended), or fully blocked?
3. Platform work before the reporting screens (recommended), or after?
