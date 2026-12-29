# INSTRUCTION-009 — Invoice numbers, password reset, email verification

Branch: `supervision/009`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-009.md`. Then commit, push, stop.
One commit per part.

## Part A — invoice numbers above 9999 are cut off (REVIEW-008 N1)
`reports.repository.ts` uses `LPAD(i.number::text, 4, '0')` in several places; PostgreSQL's `LPAD` truncates, so 12345 shows as 1234.
Fix every occurrence: pad to four digits, never shorten. Keep one definition of this, not six copies.
Test: invoices numbered 7, 9999, 10000 and 12345 show in full in every report list and CSV export that carries a number. The test must fail on the current code.

## Shared token rules (Parts B and C)
- One new table for single-use tokens: user, purpose (`password_reset` / `email_verification`), hash, expiry, used-at, created-at (`timestamptz`).
- 32 random bytes; store only the SHA-256 hash. Single use, enforced by one atomic update (two parallel requests: one succeeds).
- Issuing a new token cancels the unused ones of the same purpose.
- Lifetime: reset 1 hour, verification 24 hours.
- Links are built from a new `APP_BASE_URL` setting (default `http://localhost:5173`), never from a request header. Put the token after `#`, so it does not reach server logs. Never log or audit tokens or passwords.
- The platform database role gets no access to this table.
- All new public endpoints are rate limited like login.

## Part B — password reset
- `POST /auth/forgot-password {email}`: always the same status and body, whether or not the account exists. Send the email after the response, so timing does not reveal it either; log a send failure without the link.
- `POST /auth/reset-password {token, password}`: password minimum 8 as at registration. Invalid, expired and used tokens give one same error.
- A successful reset invalidates every earlier **refresh** token (for example a `token_version` on the user, carried in the token). Refresh tokens issued before this change count as version 0, so nobody is signed out by the deployment. Access tokens may live on until they expire (15 minutes); say so in the report.
- A successful reset also marks the email as verified (the person received the mail).
- Screens: "Forgot password?" on login, a request page, a reset page.

## Part C — email verification
- `users.email_verified_at` (`timestamptz`). The migration marks **all existing accounts as verified**.
- Registration sends the verification email. A mail failure must not fail or undo registration.
- `POST /auth/verify-email {token}`; `POST /auth/resend-verification` (signed in). `GET /auth/me` says whether the email is verified.
- An unverified user can sign in, set up a business and work. The server refuses, with 403 and code `EMAIL_NOT_VERIFIED`:
  1. accepting an invitation (today anyone can register with an invited address and take the place);
  2. sending an invoice or a quotation to a customer. Refuse before any status change or PDF.
- Screens: a verification page, a banner with "Resend", and a clear message where an action is refused.

## Not in scope
Choosing or configuring a real email service, platform-account password reset, changing password while signed in, two-factor sign-in, report caching.

## Rules
New migration files only; `down` must work. No new dependency (say why first and stop). No disabled RLS. No weakened tests: existing tests may verify their users through the real verification endpoint, reading the token from the memory email provider, not by switching the check off.
Tests (e2e) for every rule above, including: unknown email gives the same answer; expired, used and superseded tokens; parallel use; old refresh token refused after reset; existing account still verified after migration; each refused action, then allowed after verifying.
Before finishing: backend lint, tsc, unit, e2e x3, migration revert and re-run, build; frontend lint, test, build. Put real command output in the report, plus PowerShell steps to try both flows locally with `EMAIL_DRIVER=file` (where the `.eml` files appear).
