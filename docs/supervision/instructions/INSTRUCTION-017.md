# INSTRUCTION-017 — Close the gaps before going online

Branch: `supervision/017`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-017.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
Production start-up checks and `docs/deployment.md` exist. What is left: known faults that only matter once real people use it, and proof that the guide works. Production requires real SMTP, so the mail faults from REVIEW-010 (E1, E2) can no longer wait.

## Part A — no server errors from text input
A NUL character in a text field returns 500, and a lone surrogate can too where text reaches a `jsonb` column. Every request body, query string and path, on tenant, platform and public routes, must answer 400 for these, in one central place. Nested objects and arrays included. Nothing is silently altered. Keep the stricter rules of the public quotation endpoints.

## Part B — mail must not block the app (REVIEW-010 E1, E2)
1. With a mail server that accepts the connection and then stays silent, many simultaneous document sends must not use up the database pool: login and ordinary requests keep answering. Holding no connection during the send is preferred; a limit on concurrent sends below `DB_POOL_MAX`, with a clear 503 beyond it, is acceptable. Say which and why.
2. A failed send still leaves the document not marked as sent or e-mailed, and a document is never marked when nothing was sent.
3. Registration, invitation, verification and password-reset responses do not wait for the mail server. Mail goes only after the database commit. A failure is logged without tokens or addresses, and the user can ask again. Forgot-password still answers the same, in similar time, whether or not the account exists.

## Part C — operations
1. Health: a check that fails when the database or Redis is unreachable, answering within a few seconds and revealing no connection details.
2. Shutdown on SIGTERM: finish requests in progress, close database, Redis and queue connections, exit.
3. Backup script for the database and local documents, following the guide, with a non-zero exit on failure and no password printed. A restore script or exact commands that refuse a non-empty target.
4. In `docs/deployment.md` add a Linux single-server example: service file, reverse proxy with HTTPS, SPA fallback, security headers, `TRUST_PROXY_HOPS`, scheduled backup with a copy off the server.
5. Rehearse the guide: empty database, production build, `NODE_ENV=production` with test values, a local test mail server and local storage; register, issue a quotation, open its link; back up, restore into a new database, check the 13 permission rows. Put the commands and output in the report, and fix whatever in the guide was wrong.

## Not in scope
Choosing or buying a host, domain or mail service; Docker; CI changes; more than one API instance; new features.

## Rules
New migration files only; `down` must work; no test file in the migrations folder. No new dependency (say why first and stop). No disabled RLS, no `bizflow_system` in a request. No weakened tests, and no weakened production start-up checks. Do not compare the app server's clock with the database's clock.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database and on a copy with existing data, revert and re-run, build; frontend lint, test, build. Put real command output in the report.
