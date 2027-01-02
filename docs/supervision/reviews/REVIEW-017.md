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

---

## Review of rework 1

**Verdict: REWORK (three small items).** Do not merge.

### Passed
- Lint, type check, 253 unit, 240 end-to-end (3 runs and 3 database time zones), 165 frontend, builds.
- Items 1, 3, 4, 5, 7 and 8 are fixed and were re-tested: scripts run directly; a platform request during shutdown answers 200; no recipient address in the log; no password in the process list (tested with a difficult password); deep input answers 400.
- Through Nginx, with the frontend built using `VITE_API_URL=/api/v1`: login, pages, public share page and PDF download work with no policy errors.

Thank you for saying plainly what could not be run. Nginx and the browser check were run here.

### To fix

**A. Share tokens still reach the log (item 6).** Reproduced both:
- `http://.../d/<token>` is written unmasked to the default access log, because the port 80 redirect block has no `access_log`.
- With the API stopped (for example during a restart), `GET /api/v1/public/documents/<token>` writes the full token to the error log in the `connect() failed` line.

Fix, tested here (0 lines with the token):
- Port 80 block: `access_log /var/log/nginx/bizflow.access.log bizflow_masked;`
- In both share locations (`/d/` and `/api/v1/public/documents/`): `error_log /var/log/nginx/bizflow.error.log crit;`

Correct the sentence in the guide and the report that says tokens are not written.

**B. Following the guide, nobody can log in.** This was already in the first delivery and the first review missed it. The guide builds the frontend with `VITE_API_URL=https://api.example.com/api/v1`, but the Linux example serves the API on the same site and its policy says `connect-src 'self'`. A build without the variable calls `http://localhost:3000` and is blocked too.
Fix: in the Linux example, give the build command `VITE_API_URL=/api/v1 npm run build`, and say that a separate API host must be added to `connect-src`.

**C. A wrong database URL can produce a "successful" backup of the wrong database.** When the URL cannot be parsed (for example an unencoded `#` in the password), the Node error is ignored and `pg_dump` runs with its defaults. Reproduced: `Backup completed successfully.` with a dump of another database.
Fix: in both scripts use `DB_VARS="$(... node -e ...)" || exit 1` then `eval "$DB_VARS"`, and fail if host, database or user is empty. Only `sslmode` is now kept from the URL: either pass the other parameters (`sslrootcert`, `host`) or stop with an error when one is present.

### When done
Update `docs/supervision/reports/REPORT-017.md`, push `supervision/017`, and stop.

---

## Review of rework 2

**Verdict: ACCEPTED.**

Only `docs/` and `scripts/` changed since rework 1, so the test results above still apply (no backend or frontend code changed).

Re-tested here:
- **A.** Guide's Nginx configuration, including plain `http` and with the API stopped: 0 log lines contain a share token.
- **B.** The guide now gives `VITE_API_URL=/api/v1`; a build made that way was already tested through Nginx in the previous round.
- **C.** Unparseable URL, unencoded `#`, missing database, missing user and unknown parameter all exit 1 and write no file. Backup and restore still work with a difficult password.

### Noted, not required
- An IPv6 address in the database URL (`[::1]`) is passed with its brackets and will fail with a connection error. It fails loudly.
- The systemd units have never been run. Treat the first real server setup as a rehearsal: start and stop the service, run the backup timer once, and restore from that backup.
