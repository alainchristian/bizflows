# BizFlow — Feature Parity Matrix

*Verified comparison between Reference (`https://github.com/alainchristian/bizflow.git` / local `D:\projects\bizflow-repo`) and Destination (`https://github.com/alainchristian/bizflows.git` / `d:\projects\bizflows`).*

## Repository Baseline Summary

- **Reference (`bizflow.git` `main`)**: Commit `92ada41` (Step 7 — Tax Engine). Local `D:\projects\bizflow-repo` working tree also contains uncommitted Step 8 (Quotations) and Step 9 (Invoicing + Audit + Overdue Scheduler).
- **Destination (`bizflows.git` `main`)**: Commit `17dd7e7` — already contains **100% of Steps 1–9** from the reference working tree (zero files missing in `backend/src`, `backend/test`, or `docs`), **plus**:
  - Native Windows no-Docker stack (PostgreSQL 16 + Memurai + `LocalStorageProvider` with HMAC-signed URLs + `FileEmailProvider` `.eml` output + PowerShell bootstrap/dev/seed scripts).
  - Automatic JWT `401` access-token refresh in `frontend/src/lib/api.ts`.
  - Complete Light/Dark SaaS UI redesign, collapsible sidebar, top bar with `⌘K` Command Palette, Operational Dashboard (`/overview`), and 8 interactive Design Guidelines screens (`/design-guidelines`).

---

## Feature Parity Matrix

| Feature | Reference (`bizflow`) Status | Destination (`bizflows`) Status | Required Action |
|---|---|---|---|
| **Authentication** (register, login, refresh, `/auth/me`, JWT guards) | Complete | Complete (enhanced with auto-refresh on 401) | Retain destination implementation |
| **Organizations & Multi-Tenancy** (orgs, settings, org switcher, `TenantScopedRepository`, PostgreSQL RLS) | Complete | Complete | Retain destination implementation |
| **Users, Roles & Permissions** (Owner/Admin/Member, invitations, `PermissionGuard`) | Complete | Complete | Retain destination implementation |
| **CRM** (leads, lead conversion, customers, contacts, notes) | Complete | Complete (enhanced with related invoices/quotations on customer detail & slide-over lead drawer) | Retain destination implementation |
| **Catalog** (products/services, integer minor-unit pricing, SKU, active toggle, tax rule FK) | Complete | Complete (enhanced with slide-over drawer) | Retain destination implementation |
| **Tax Engine** (basis-point inclusive/exclusive `TaxCalculationService`, `tax_rules` RLS) | Complete | Complete | Retain destination implementation |
| **Quotations** (snapshotted line items, state machine, PDF, email, convert to invoice) | Complete (uncommitted in local ref) | Complete (enhanced with status filters, metric strip, document sheet) | Retain destination implementation |
| **Invoicing** (standalone + from-quotation, concurrency-safe numbering, PDF, email, void, credit notes, BullMQ overdue job) | Complete (uncommitted in local ref) | Complete (enhanced with status filters, metric strip, confirm dialog on void) | Extend for Step 10 payment reconciliation (`partially_paid` / `paid`) |
| **Payments** (manual payment recording, partial payments, provider adapter interface, payment links, refunds, invoice balance updates, audit logs) | Missing (Next step in `CLAUDE.md`) | Missing → **Implementing now (Step 10)** | Build full `payments` module (DB migration + RLS + provider adapter + service + controller + E2E/unit/isolation tests + frontend Payments page & invoice payment recording) |
| **Audit Logs** (append-only DB-trigger-enforced `audit_logs`, invoice & credit note mutations) | Complete (uncommitted in local ref) | Complete | Extend to log payment creation & refunds |
| **Dashboard / Reports** (operational KPIs, status distribution, recent records, pending actions) | Missing | Partially implemented (`/overview` live client aggregation) | Upgrade with real collected payments & balance metrics from Step 10 |
| **Expenses** (Step 12) | Missing | Missing | Out of reference parity scope; tracked for Step 12 in `build-order.md` |
| **Tasks** (Step 12) | Missing | Missing | Out of reference parity scope; tracked for Step 12 in `build-order.md` |
| **Notifications** (Step 13) | Missing | Missing | Out of reference parity scope; tracked for Step 13 in `build-order.md` |
| **Subscriptions** (Step 14) | Missing | Missing | Out of reference parity scope; tracked for Step 14 in `build-order.md` |
| **Local Dev Environment** | Docker Compose (Postgres, Redis, MinIO, MailHog) | Native Windows (no Docker: Postgres 16, Memurai, local signed storage, `.eml` email) | Preserve destination native Windows workflow |
