# Scheduled/background jobs

Step 9's overdue-invoice check is the first scheduled job in this
codebase (blueprint Section 36) and establishes the pattern every future
one (recurring invoices in Step 15, subscription renewal/dunning checks)
should follow. Get the two problems below wrong once, generically, rather
than solving them again per job.

## Problem 1: a scheduled job has no tenant to key RLS off of

Every table's Row-Level Security policy is `USING (organization_id::text =
current_setting('app.current_org_id', true))`. That session variable is
set by `OrganizationContextGuard` from the current HTTP request -- a
scheduled job has no request, so the setting is unset, `current_setting(...,
true)` returns NULL, and `organization_id::text = NULL` is false for
*every* row. A background job connecting as the normal `bizflow_app` role
with no session variables set would see zero rows in every tenant table,
including `organizations` itself -- there would be no way to even
enumerate which organizations exist, let alone process their invoices.

This is not a bug to route around per-job; it needs one deliberate answer,
reused everywhere. Two options considered and rejected:

- **Loop per-organization, setting `app.current_org_id` for each in turn**
  (the same technique `test/utils/backdate-for-testing.ts` uses for a
  single row in tests): doesn't solve the chicken-and-egg problem of
  listing organizations in the first place (`organizations`' own RLS
  policy has the identical unset-session-variable blind spot), and would
  make an all-organizations bulk transition into N round-trips instead of
  one set-based `UPDATE ... WHERE due_date < now()`.
- **Connect as the migration superuser** (`bizflow`, `MIGRATION_DATABASE_URL`):
  works (superusers bypass RLS), but hands background-job code the same
  credential that can run arbitrary DDL and was deliberately kept out of
  the running application entirely (see `CreateAppRole`'s doc comment).
  Blast radius far wider than what a job actually needs.

**The answer: a third Postgres role, `bizflow_system`** (`CreateSystemRole`
migration, `SYSTEM_DATABASE_URL`). Same table/sequence grants as
`bizflow_app` (SELECT/INSERT/UPDATE/DELETE on every table -- ordinary DML,
no DDL rights), plus `BYPASSRLS`. It exists for exactly one purpose:
scheduled/background-job code that must legitimately operate across every
organization at once. `SystemDataSourceService`
(`common/database/system-data-source.service.ts`) is a second, independent
TypeORM connection pool using this role, with no entities of its own
(job code runs raw parametrized SQL, not the ORM's entity layer).

**The rule that keeps this safe: `SystemDataSourceService` is injected
ONLY into job classes** (`OverdueInvoicesService`), never into a
controller or any service reachable from an HTTP request. There is
nothing in the type system stopping a future developer from injecting it
into a controller -- the discipline is "don't", enforced by code review,
the same way the tenant-scoping rules already rely on convention plus RLS
as the backstop rather than a compiler guarantee. When Step 15's recurring-
invoice job (or any future one) needs cross-tenant access, it reuses this
exact role/connection rather than inventing a new bypass or widening an
existing RLS policy with a system-role carve-out clause.

## Problem 2: safe under multiple worker instances

Blueprint Section 36: jobs must be "idempotent... use database-level
locking or a distributed lock (Redis) to avoid double-execution across
multiple worker instances." `OverdueInvoicesService.run()`:

```sql
SELECT id, organization_id, status FROM invoices
WHERE status IN ('sent', 'partially_paid') AND due_date < CURRENT_DATE
FOR UPDATE SKIP LOCKED;
```

`FOR UPDATE SKIP LOCKED` is the specific mechanism: if a second worker (or
a second overlapping run of this same job -- e.g. a slow run still in
flight when the next scheduled tick fires) executes concurrently, it locks
and processes whatever rows are still unlocked; any row the first
transaction already grabbed is silently skipped rather than blocked on.
Two workers can run this literally at the same instant and never both
transition the same invoice. Each locked row's `UPDATE ... SET status =
'overdue'` and its `audit_logs` insert happen in the same transaction as
the lock, then commit together.

This is deliberately *database*-level locking, not the Redis distributed
lock the blueprint offers as the alternative -- one less moving part
(no separate lock key/TTL/expiry to manage), and it's exactly the kind of
problem row-level locking exists to solve.

**Proven, not just asserted:** `invoicing.e2e-spec.ts`'s "Scheduled
overdue-invoice check" block has two tests -- calling
`OverdueInvoicesService.run()` twice in a row (sequential idempotency: the
second run transitions nothing new) and calling it twice via `Promise.all`
with no `await` between them (concurrent safety: the eligible invoice is
transitioned in exactly one of the two results, never both, never
neither).

## BullMQ: registration is separately idempotent from execution

The queue infrastructure itself (`@nestjs/bullmq`, connecting to
`REDIS_URL`) is registered in `InvoicingModule`. The repeatable schedule
is registered via `queue.upsertJobScheduler(id, repeatOpts, jobTemplate)`
-- bullmq 6.x's Job Scheduler API, not the older per-job `repeat` option
on `Queue.add` (removed in this version). "Upsert" is the operative word:
calling this with the same `jobSchedulerId`
(`'check-overdue-invoices-repeat'`) on every app boot -- including from a
second running instance of the API -- updates/keeps the existing schedule
rather than creating a duplicate one. This is a *separate* safety property
from the SKIP LOCKED mechanism above: it keeps the schedule itself
singular, while SKIP LOCKED keeps concurrent *executions* of that schedule
safe. Both matter; neither substitutes for the other.

`OVERDUE_CHECK_CRON` (default hourly, `0 * * * *`) controls the cron
pattern; `docker-compose.yml` overrides it to run every 20 seconds so the
job is actually observable during a manual browser walkthrough without a
long wait, and passes `immediately: true` so the first run fires at boot
rather than waiting for the first tick.

## Where this runs, and the extraction point

The blueprint frames scheduled work as running in "a separate worker
process (same codebase, different entrypoint)... keeping the API
responsive under load." For now, the BullMQ worker (`OverdueInvoicesProcessor`)
runs **in-process** with the API -- one Nest application, one entrypoint,
same as everything else in this modular monolith. This is a genuine,
deliberate simplification, not an oversight: at MVP scale, one lightweight
per-hour job doesn't threaten API responsiveness, and splitting entrypoints
now would add process/deployment complexity (a second Docker service,
its own health check, its own scaling story) with no present payoff.

**The extraction point, when it's actually needed:** move
`BullModule.registerQueue`/the `@Processor` class into their own
`main.worker.ts` entrypoint (a second `nest build` target, a second
`docker-compose.yml` service) that does nothing but connect to Redis and
process jobs -- `OverdueInvoicesService`'s own logic doesn't change at all,
since it already knows nothing about HTTP or the API process. This is
the same "module boundaries drawn so they could become service
boundaries later" principle the blueprint applies to the modular monolith
as a whole (Section 17-18).

## Testing without a real queue

None of `OverdueInvoicesService`'s tests go through BullMQ/Redis at all --
they call `app.get(OverdueInvoicesService).run()` directly, the same way
`TaxCalculationService`'s tests call it directly rather than through an
HTTP round-trip. The queue/processor/scheduler wiring itself has no
dedicated test, the same way `SmtpEmailProvider` doesn't either -- it's a
thin, mechanical adapter around a well-tested third-party library, and
the domain logic it dispatches to is where the actual correctness (and
its tests) live. CI does run a real Redis service (added in this step)
so `InvoicingModule`'s module graph -- which now always registers
`BullModule.forRootAsync`/`registerQueue` -- can actually initialize
during e2e test bootstrap.
