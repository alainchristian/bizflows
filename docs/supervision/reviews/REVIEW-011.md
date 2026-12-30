# REVIEW-011 (first pass) — Parts A–D at commit `4ef8822`

**Verdict: REWORK** (one bug, two small items). Part E is still to be reviewed.

Note: while this review was running, `supervision/011` was force-pushed and now holds only Part A (`df08f6d`, same `docs/deployment.md` change). The commits reviewed here are kept on branch `supervision/011-first-pass`.

## Verified
- Fresh database, Node 24: tsc, unit 232, 24 migrations, revert and re-run of the new one, e2e 202/202 (3 runs and 3 database time zones), builds, frontend 123/123.
- Part A: the guide now covers G1 and G2 (read; not re-run by me).
- Part B: refused for tenant token, no token, empty or too long reason, another business's payment, an older payment, a second cancel, an old payment without saved state, and after the owner chose Free. Cancelling restores the previous state. 10 simultaneous cancels: one succeeds. `bizflow_app` cannot read payments; the platform role cannot change amounts, undo a cancellation or delete. Dialog and history work in the browser.
- Part C: with a suspended business I opened every tenant screen, including detail pages and forms by address. Save and action buttons are disabled, view and export work, and reactivating enables them again.
- Part D: totals match the database, cancelled payments are excluded, currencies stay separate, months are UTC.

## F1 (bug) — two payments recorded together can never be cancelled
In 4 of 40 attempts, recording two payments for one business at the same moment left **both** refused.
Cause: `recorded_at` is the time the transaction started, not the time it got the lock on the subscription. A transaction that started first but waited is stored as older, although it extends the paid period last. "Latest" (`ORDER BY recorded_at DESC`) then picks the wrong one: that one fails "subscription has changed", the other "not the latest". The 4 businesses with this wrong order are the 4 that were stuck.

Required: order payments by the order they were applied (for example `clock_timestamp()` taken after the lock, or a sequence column), and add an e2e test that records two payments at once, repeatedly, and then cancels both, latest first.

## Small items
**F2.** At 1366 px the payment history table is cut off on the business page (first and last columns; "Cancel payment" wraps and is half hidden).
**F3.** For the owner of a suspended business, "New Organization" (top bar), "+ New organization" (account page) and the create form stay enabled. The server refuses with a clear message, so this is cosmetic, but Part C asks for no dead buttons. Members who do not own a suspended business must still be able to create one.

## Bringing B–D back after Part E
- Cherry-pick `6cc639e 8e29477 9ee1593 11e6208 f6bf263` from `supervision/011-first-pass`; do not rewrite them from scratch.
- If Part E adds migrations, the cancellation migration must run after them or be shown to work in either order (number `1788600000014` may collide).
- Re-check against E: amounts and dates on the cancel dialog, history and overview (E2, E4); `bigint` amounts (E5); any new setting or price screen must respect suspension (C).
- Do not force-push again: add commits, so work already reviewed stays.
