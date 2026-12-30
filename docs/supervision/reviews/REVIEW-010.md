# REVIEW-010 — commit `4d2f7d4`

**Verdict: REWORK** (one item, documentation only).

## Verified
- Fresh database, Node 24 and 22: tsc, unit 232, migration revert/re-run, build; frontend 117 tests, build.
- e2e 196/196: repeated runs, three database time zones, `TZ=Pacific/Kiritimati`, `TZ=Africa/Kigali`, `DB_POOL_MAX=1`. REVIEW-009 T1 and T2 are fixed.
- A production start following `docs/deployment.md`: migrate, set role passwords (with `'`, `"`, `$`), create owner, start. Bad settings are refused by name, without values. Invoice send and signed local download work. No password or link in the log.
- `TRUST_PROXY_HOPS=1`: limit per client; a forged left-hand address does not escape it.
- The vitest grouping added in `8d4d83b` is accepted; no test was weakened.

## F1 (critical) — the documented restore opens platform data to the tenant role
Following "PostgreSQL restore" (migrate first, then `pg_restore --clean`), or restoring over an existing database, leaves `bizflow_app` and `bizflow_system` with `SELECT, INSERT, UPDATE, DELETE` on `platform_users`, `platform_audit_logs`, `plans`, `subscriptions`, `subscription_payments`, `organization_status` and `user_owner_history`. Proven: as `bizflow_app`, platform administrator e-mails and password hashes can be read, and plans and subscriptions can be written.

Cause: the migrations set default privileges. Tables that `pg_restore --clean` recreates receive them, and the dump does not revoke them.

Restoring into an **empty** database (no migration first, no `--clean`) gave permissions identical to a fresh install.

### Required
1. `docs/deployment.md`: restore only into a new, empty database. Remove `--clean` and the "run `migration:run` first" step. On a new PostgreSQL server, create the three roles first (give the commands, including the attributes the migrations set, such as `BYPASSRLS`), restore, then run `db:set-role-passwords`, then point the API at the restored database.
2. Warn that restoring over an existing or migrated database is not allowed, and why.
3. Add a permission query to run after a restore, with the expected output.
4. Follow your own steps once on a throwaway database and paste the output, showing `bizflow_app` cannot read `platform_users`.

No code change is needed. Update `REPORT-010.md` with a "Rework 1" section.

## Required before real e-mail is switched on (deferred: the Product Owner keeps dummy e-mail for now)
**E1.** With default settings (`SMTP_TIMEOUT_MS=10000`, pool wait 5000) and a silent mail server, 12 simultaneous invoice sends made a **login fail with 500**. A send holds a database connection while it waits. Part D2's "other requests still work" holds for one send, not for many. Fix: hold no connection during the send, or limit concurrent sends below the pool size.
**E2.** Registration waits for the mail (10 s here). Send it after the response, as Gemini suggested.

---

# Re-review of Rework 1 — commit `7808ee4`

**Verdict: ACCEPTED.** F1 is fixed. Only `docs/deployment.md` and the report changed, so the earlier test results stand.

Followed the new steps on a second, newly created PostgreSQL 16 server: roles, empty database, restore, set passwords, start. Table, column, function and default permissions and row policies matched the source (the one difference is an explicit and an implicit owner-only entry). The step 6 output matches as documented. Tenant login, creating an invoice and platform login work.

## Two errors left in the guide (first item of the next instruction)
Both fail loudly; neither exposes data.
- **G1.** Step 3 fails on a new server: it connects through `MIGRATION_DATABASE_URL`, whose database `bizflow` does not exist yet (`FATAL: database "bizflow" does not exist`). Connect to the `postgres` database.
- **G2.** The guide does not say the administrator role must be named as on the source server, or how to create it. With another name the restore stops at `role "bizflow" does not exist` (`ALTER DEFAULT PRIVILEGES FOR ROLE bizflow`).
