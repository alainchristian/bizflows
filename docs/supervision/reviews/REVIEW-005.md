# REVIEW-005 — Verdict: ACCEPTED (after Rework 1)

Branch `supervision/005`, commit 69a20fc. Reviewed 29 December 2026.

The billing core is sound. Six items below need fixing before merge.

## Verified by the supervisor
On a fresh database (Node 24, PostgreSQL 16): backend lint and tsc clean, unit 190/190, e2e 172/172 three times and again under three database time zones, migration revert and re-run, build. Frontend 78/78, build.

Live probes that passed:
- The tenant database role cannot update, insert or delete plans, subscriptions or subscription payments, or replace the billing functions.
- 12 parallel invoice creations at 8 of 10 gave exactly 2 successes. Converting a quotation at the limit is refused.
- Expired: writes 403 SUBSCRIPTION_REQUIRED, reads 200, invitation acceptance refused. Last day of grace still writes; one minute past grace does not.
- Choose Free: refused to an admin, while suspended, and when not expired.
- Payments: 409 without a price, duplicate reference refused (also different case and spaces, and 6 in parallel), tenant tokens 401, underpayment flagged in the audit log.
- A suspended owner cannot create another business.

Also seen: the reactivate "already active" check was corrected (the UPDATE result is a tuple). Correct fix, but it was not listed in the report. List such fixes.

## Rework

### R1. A second free trial is possible (required)
The trigger looks only at businesses the user owns **now**. Reproduced: A creates Farm 1, invites B as owner, B demotes A to member, A creates Farm 2: Farm 2 is `trialing`.
The rule is "first business a user **ever** owns".
- New migration 012 (do not edit 011; it is already applied on the development database), with a working `down`.
- Keep a permanent record per user who has ever held the owner role, written by a trigger on `memberships` (insert, and update of role). Backfill from current owners.
- The subscription trigger checks that record instead of current memberships. Keep the per-user lock.
- No privileges on the new table for `bizflow_app`, `bizflow_system`, `bizflow_platform`. Pinned `search_path`, EXECUTE revoked from PUBLIC.
- e2e: the sequence above gives an expired Farm 2. A co-owner who never created a business still gets no trial later (current behaviour).

### R2. Expired business is shown as "Unlimited" (required)
Plan & billing for an expired business shows users `1 / Unlimited` and invoices `0 / Unlimited`, because there are no limits to read. Show the usage without a limit, for example `1` with "no active plan". Component test.

### R3. Expired invitations still counted on Plan & billing (required)
With 1 member and 2 expired invitations, the page shows `3 / 3`, while the invitation list is empty and inviting succeeds. Count only unexpired pending invitations, the same rule the limit check uses. e2e.

### R4. `PATCH /platform/plans/:code` with `{"name": null}` returns 500 (required)
Database not-null error. Return 400. e2e.

### R5. Plan limit messages (required)
- INSTRUCTION-005 T4 asked for the limit and a **link** to Plan & billing. There is no link. Add it where the error is shown: new invoice, convert quotation, invite member. Component test.
- On invitation acceptance the person accepting is told to upgrade on a page they cannot open. Say that the business has reached its user limit and to ask its owner.

### R6. Missing tests (required)
The subscriptions e2e file has no test for: invitation acceptance when expired and at the user limit; quotation conversion at the invoice limit; a non-owner trying to choose Free. Behaviour is correct today; add the tests.

## Not rework: product owner to decide
These follow INSTRUCTION-005 as written; the gap is in the instruction.
1. Changing plan applies to all remaining paid time. Probe: after about 8 months of Starter, one month of Business turned all of it into Business.
2. Paying during the trial ends the trial at once: remaining trial days and Business limits are lost.

## Carry-over (before deployment)
The `SECURITY DEFINER` billing functions read `memberships` and `organization_status` as their owner. They rely on the migrating role bypassing RLS (true for the current superuser). With a non-superuser migrator, the second-business and suspended-owner checks would silently pass.

## Instructions to Gemini
Work on `supervision/005`. Fix R1–R6 only. Add a "Rework 1" section to `docs/supervision/reports/REPORT-005.md` with real output: backend lint, tsc, unit, e2e x3, build, migration up/down/up; frontend lint, test, build; PowerShell commands. Push and stop.

## Re-review of Rework 1 — ACCEPTED

Commit a7b1176. Reviewed 29 December 2026. The text above records the first review.

On a fresh database: backend lint and tsc clean, unit 190/190, e2e 176/176 three times and again under three database time zones, build. Frontend 80/80, build. Migrations 012 and 011 reverted and re-applied on a database with data; the backfill recorded every current owner (906 of 906).

| Item | Result | Checked live |
|---|---|---|
| R1 second trial | Fixed | Expired after demotion and after removal; 6 parallel first businesses gave exactly 1 trial; tenant role cannot read or change the history |
| R2 "Unlimited" when expired | Fixed | Shows "(no active plan)" |
| R3 expired invitations counted | Fixed | 1 of 1 member counted |
| R4 `name: null` | Fixed | 400 |
| R5 limit messages | Fixed | Link to /billing on convert quotation and invite; invitee told to ask the owner |
| R6 missing tests | Added | 4 more e2e tests |

Still open from the first review: the two product decisions are taken (INSTRUCTION-006), and the `SECURITY DEFINER` / non-superuser migrator note stays in carry-over. It now also covers migration 012.
