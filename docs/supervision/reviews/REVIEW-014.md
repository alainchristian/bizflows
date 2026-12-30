# Review 014: Secure link to share a quotation or invoice

**Verdict: REWORK (small fixes).** Branch `supervision/014`, head `83a0fe4`. The server side is accepted as it is.

## Verified
- Backend lint, tsc, 253 unit tests, build; 222 e2e tests three times and in three database time zones; frontend lint, 149 tests, build. Migration 017 reverts and re-runs.
- Draft and void refused; six simultaneous creates give one link; other business 404 on read, create and switch off.
- Public response holds only the listed fields; the three security headers are present; PDF streams; suspended 404; switched-off, unknown and malformed give the same 404; a new link differs and the old one stays dead; a voided invoice shows cancelled with no balance and no PDF.
- As `bizflow_app` with no context, both new tables return no rows. No token in API logs or audit values. No stuck transactions.
- Browser: create, copy, turn off; public page signed in and signed out, on a 375 px screen, downloads the PDF, sends no login token or organization header, no sideways scroll, no page errors.

## Required
### G1. "Copy link" says "Copied" when nothing was copied
`ShareLinkPanel` calls `navigator.clipboard?.writeText(url)`. Where the browser offers no clipboard (the app opened over plain `http` on a network address), this does nothing and the button still shows "Copied".
**Fix:** show "Copied" only after a real write. Otherwise say it could not be copied and select the link text so the user can copy it by hand. Test both cases.

### G2. "Share link" does nothing once a link exists
The panel is already shown, and the button stays beside it. A click sends no request and changes nothing.
**Fix:** hide the button while an active link is shown (invoice and quotation). Test it.

### G3. A customer never sees the public page in dark
The page follows the theme saved by the app, which is "light" for a visitor who never used it. With the phone set to dark, it stays light.
**Fix:** on `/d/:token` only, follow the device setting (`prefers-color-scheme`). Do not change or save the app's theme choice. Test it.

### G4. New settings are not documented
Add `PUBLIC_SHARE_THROTTLE_TTL_MS` and `PUBLIC_SHARE_THROTTLE_LIMIT` to `backend/.env.example` and `docs/deployment.md`. In `deployment.md`, say that share links are built from `APP_BASE_URL` too, and that behind a reverse proxy `TRUST_PROXY_HOPS` must be set, or all customers share one rate limit.

## Gemini: what to do
Fix G1 to G4 on `supervision/014`, add a section "Rework 1" to `docs/supervision/reports/REPORT-014.md`, run backend lint and tsc and frontend lint, test and build, push, and stop. Do not merge.

---

## Re-review of Rework 1 (head `52fbf80`)

**Verdict: ACCEPTED.** G1 to G4 are fixed.

- Frontend lint (no errors), 153 tests three times, build. Backend code is unchanged, so the results above stand.
- G1, browser: "Copied" only after a real copy; with no clipboard or a refused write, a message appears and the link is selected.
- G2: no "Share link" button while a link is shown.
- G3: a visitor with no saved app theme follows the phone, including a live change; the app's saved choice is not changed.
- G4: settings documented.

## Noted, not required
On a light device, a visitor who has set the BizFlow app to dark still sees the public page in dark (readable). The app's outer theme keeps its `dark` class around the page. Customers are not affected. Fix when this page is next changed.
