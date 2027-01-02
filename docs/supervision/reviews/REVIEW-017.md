# REVIEW-017 — Close the gaps before going online

**Verdict: REWORK.** Do not merge.

## What passed
- Lint, type check, 253 unit tests, 238 end-to-end tests (3 runs and 3 database time zones), 165 frontend tests, builds, migration revert/re-run.
- Bad text (NUL, lone surrogate) answers 400 in bodies, queries, paths, URL-encoded forms, public and platform routes. Emoji still work.
- Silent mail server with 20 sends at once: 5 tried, 15 got 503, login, lists and health stayed fast, every invoice stayed draft and not e-mailed.
- Registration, verification and password-reset responses do not wait for mail.
- Shutdown during a tenant request or a slow send: the request finished and the process exited.
- Backup and restore work when run with `bash`; restore refuses a non-empty database; 13 permission rows restored.

## To fix (each was reproduced)

### 1. The backup command in the guide does not run
`scripts/backup.sh` and `scripts/restore.sh` are committed as `100644`. Running `scripts/backup.sh` as the guide says gives `Permission denied` (exit 126), so the nightly backup service would fail every night.
Fix: `git update-index --chmod=+x scripts/backup.sh scripts/restore.sh` (needed on Windows). Add `*.sh text eol=lf` to `.gitattributes`. Check with `git ls-files -s scripts`.

### 2. The security headers block the app's fonts
Served through the guide's Nginx configuration, the browser refuses the Google Fonts stylesheet from `frontend/index.html` because of the Content-Security-Policy.
Fix: allow `https://fonts.googleapis.com` in `style-src` and `https://fonts.gstatic.com` in `font-src` (or host the fonts yourselves, without a new dependency). Open the built app through the proxy and show no policy errors in the console, including after login and on a public share page.

### 3. Platform requests fail during shutdown
A platform request waiting on the database when SIGTERM arrives answers **500** (the same request without SIGTERM answers 200). `PlatformDataSourceService` closes its connections in `onModuleDestroy`, which runs before the HTTP server has finished its requests.
Fix: close it in `onApplicationShutdown`; do the same for `SystemDataSourceService` so a running job is not cut first. Add a test with a request in progress during shutdown, for tenant and platform.

### 4. The log contains the recipient's e-mail address
When the mail server rejects a recipient, the log shows: `Failed to send verification email: Can't send mail - all recipients were rejected: 550 5.1.1 <privateperson@probe.test> user unknown`.
Fix: never log the mail error message. Log an error code or class only. Cover every mail path, including document send (which logs through the exception handler). Test with a server that rejects the recipient.

### 5. The database password is visible to other users of the server
While the backup runs, the process list shows `pg_dump --dbname=postgres://user:PASSWORD@...`.
Fix: keep the password out of command arguments in both scripts (for example `PGPASSWORD` or a temporary password file with mode 600). It must still work with URL-encoded characters in the password.

### 6. Share links are written to the web server log
The token in `/d/<token>` and `/api/v1/public/documents/<token>` gives access to the document and lets the holder accept or decline. The guide's Nginx configuration uses the default access log, which records the full path.
Fix: in the guide, mask these tokens in the access log (or turn logging off for these two paths), and show the resulting log line. Check the error log too.

### 7. Very deeply nested input
- A body with 5,000 nested arrays answers **500** (`Maximum call stack size exceeded`).
- The new check stops looking after 32 levels and lets the rest through.
Fix: answer 400 for anything nested deeper than the limit.

### 8. Smaller points in the guide and script
- The guide never says to create the `bizflow` user or `/var/lib/bizflow/storage`. The service will not start if the `ReadWritePaths` directory is missing.
- If `STORAGE_LOCAL_DIR` is wrong, `backup.sh` exits 1 but leaves the database dump behind, although it says partial files are removed. Check the directory before dumping.

## In the report
Say which parts of the guide you actually ran. The rehearsal output shows no Nginx or systemd step. If you cannot run them on your machine, write that plainly.

## Noted, not required now
When the mail server times out, sending a document answers a plain "Internal server error". A clearer message would help users.

## When done
Update `docs/supervision/reports/REPORT-017.md`, push `supervision/017`, and stop.
