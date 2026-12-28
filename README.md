# BizFlow

A global, professional business-management SaaS (CRM + Sales + Invoicing + Payments) for small service-based businesses.

## Where to start

- **`CLAUDE.md`** — standing instructions for Claude Code working on this repo. Read this first, every session.
- **`docs/product/blueprint.md`** — the full product, business, and technical blueprint (source of truth for scope and rationale).
- **`docs/roadmap/build-order.md`** — the sequenced development plan. Work through it in order; update the "Current build step" note in `CLAUDE.md` as steps complete.

## Getting started

This project runs **natively on Windows — no Docker**.

| Docker service (original) | Native replacement |
| --- | --- |
| `postgres` | Local PostgreSQL 16 service, port 5432 |
| `redis` | Memurai (Redis-compatible) service, port 6379 |
| `migrate` | `npm run migration:run` (run by `scripts/start-dev.ps1`) |
| `minio` + `minio-init` | `STORAGE_DRIVER=local` — PDFs saved under `backend/.local-storage/`, downloaded via HMAC-signed `/api/v1/files/local` links |
| `mailhog` | `EMAIL_DRIVER=file` — each email is written as a `.eml` file to `backend/.local-mail/` |

One-time setup (PowerShell, from the repo root):

```powershell
.\scripts\setup-db.ps1                     # prompts for the postgres superuser password; creates bizflow role + DB
cd backend;  npm install; cd ..
cd frontend; npm install; cd ..
```

Then each time:

```powershell
.\scripts\start-dev.ps1   # runs migrations, opens API + frontend windows
```

API: `http://localhost:3000/api/v1` (health at `/api/v1/health`), frontend: `http://localhost:5173`.

`backend/.env` holds the native configuration; `backend/.env.example` documents every variable.

## Status

Step 7 — Tax Engine (basic) complete. Next step: **Step 8 — Quotations** (see `docs/roadmap/build-order.md`). Read `docs/multi-tenancy/tenant-isolation.md`, `docs/security/rbac.md`, and `docs/architecture/tax-engine.md` before adding a new tenant-scoped table, endpoint, permission, or anything that computes tax.
