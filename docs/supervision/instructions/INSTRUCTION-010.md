# INSTRUCTION-010 — Test fixes and readiness for real customers

Branch: `supervision/010`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-010.md`. Then commit, push, stop.
One commit per part.

## Part A — two test defects (REVIEW-009 T1, T2). Do these first.
1. `connection-pool.e2e-spec.ts`: the F2 test fails on Linux with `ECONNRESET`. Make the server listen (`await app.listen(0)` after `app.init()`).
2. `invoicing.e2e-spec.ts`, the two overdue-job tests: "yesterday" is built in local time, the job compares with the UTC date, so they fail 00:00–02:00 in Kigali. Build the date from the UTC day. Change no production code and no assertion.
Proof: run the whole e2e suite once with `TZ=Pacific/Kiritimati` (UTC+14) and paste the result. If anything else fails there, report it; do not fix it unasked.

## Part B — refuse to start with unsafe production settings
When `NODE_ENV=production`, startup fails with a message naming every bad setting (never printing its value):
- any JWT secret shorter than 32 characters, equal to another, or an example value from `.env.example`;
- any database URL using a password that is written in the repository (`bizflow`, `bizflow_app_dev_password`, `bizflow_system_dev_password`, `bizflow_platform_dev_password`);
- `EMAIL_DRIVER` other than `smtp`, missing `SMTP_HOST`, or a sender address at `bizflow.example`;
- `STORAGE_DRIVER=memory`, or missing settings that the chosen driver needs (including the local signing secret);
- `APP_BASE_URL` not `https` or pointing at localhost; `CORS_ORIGINS` empty, `*` or localhost.
Development and test behave as today. Unit tests: one valid production set, and each rule failing on its own.

## Part C — database role passwords
Old migrations hard-code the passwords of `bizflow_app` and `bizflow_system`. Do not edit them.
Add `npm run db:set-role-passwords`: connects with `MIGRATION_DATABASE_URL` and sets the passwords of `bizflow_app`, `bizflow_system` and `bizflow_platform` to those in their three URLs. Never print or log a password or the SQL containing one; handle quotes and other special characters safely; safe to run twice.
State in the report whether re-running any migration resets a password.
Test with a password containing `'`, `"` and `$`: the role can then log in and the old password is refused. The test must restore the passwords it changed.

## Part D — behind a web server, and slow mail
1. `TRUST_PROXY_HOPS` (integer, default 0). With 0 an `X-Forwarded-For` header is ignored. With 1, login limits count per real client behind one proxy. Test both, including that a forged header cannot escape the limit at 0.
2. `SMTP_TIMEOUT_MS` (default 10000) applied to connection, greeting and socket. Test against a local server that accepts the connection and stays silent: the send fails in time, the invoice stays unsent, other requests still work.
3. `POST /auth/resend-verification` sends the mail after the response, as forgot-password does.

## Part E — deployment notes
`docs/deployment.md`: every production setting, the order of steps (migrate, set role passwords, create platform owner, start), how to generate secrets, what to back up (database and documents) with the `pg_dump` and restore commands, and that rate limits are held in memory, so run one API instance for now. Only describe what the code does.

## Not in scope
Choosing or buying an email or hosting provider, Docker or CI changes, shared rate limit storage, timestamp column types, report caching.

## Rules
New migration files only (none is expected). No new dependency (say why first and stop). No disabled RLS. No weakened tests.
Before finishing: backend lint, tsc, unit, e2e x3, e2e once with `DB_POOL_MAX=1`, build; frontend lint, test, build. Put real command output in the report.
