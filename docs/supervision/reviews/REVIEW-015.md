# REVIEW-015 — Customer accepts or declines a quotation from the share link

Branch `supervision/015` at `612fa2d`. **Verdict: REWORK** (four small fixes).

## Checks run by the supervisor
- Backend lint/tsc, 253 unit tests, 227 e2e x3 and x3 database time zones, migration 018 revert and re-run, build: pass. Frontend 159 tests and build: pass.
- 15 rounds of accept + decline + switch-off at once: one outcome and one audit entry each, no stuck transactions.
- Converting an accepted quotation twice at once: one invoice.
- Browser, 375 px: light and dark, keyboard accept, decline with reason, stale page (409), past date, detail page text in business time zone, app saved dark on a light device: correct, no page errors.

## Required
**G1 — An invisible name is accepted.** A name made only of non-breaking spaces (U+00A0), zero-width spaces (U+200B) or ideographic spaces (U+3000) returns 200 and the quotation is accepted with a blank name. This is permanent and the business sees "Accepted by" nobody.
Fix (server and screen): trim all Unicode whitespace; require at least two letters or numbers in any script (`\p{L}`, `\p{N}`); reject bidirectional override and isolate characters (U+202A–U+202E, U+2066–U+2069) and C1 controls (U+0080–U+009F). Keep U+200C and U+200D inside names, some languages need them.

**G2 — A lone surrogate gives 500.** `responderName: "ab\ud800"` or `reason: "x\udfff"` fails with `invalid input syntax for type json` when the audit entry is written. The transaction rolls back, but Part A.1 requires 400. Reject unpaired surrogates in both fields.

**G3 — Link switched off while the page is open.** Confirming shows "Document not found" inside the dialog; closing it leaves the document with working-looking Accept and Decline buttons. On a 404 from either POST, close the dialog and show the page's "Document not found" state.

**G4 — Two words for one answer.** The public page says "Quotation declined" under a badge reading "Rejected". Use "Declined" on the public badge.

## Tests to add
e2e: each G1 and G2 input returns 400 and the quotation stays `sent`; a two-character non-Latin name is accepted. Frontend: G3 and G4.

## After the fixes
Same rules and full checks. Update `REPORT-015.md`, commit, push, stop. Do not merge.

---

## Rework 1 — `1c8b20d` — Verdict: ACCEPTED

- Full suite again: 253 unit, 227 e2e x3 and x3 database time zones, migration revert and re-run, build; frontend 161 tests and build. All pass.
- G1, G2: nine bad names and five bad reasons give 400 on the running app and the quotation stays `sent`; a non-Latin name and an emoji in a reason are accepted.
- G3: after switching off the link, confirming shows "Document not found"; no dialog, no buttons.
- G4: badge reads "Declined". No page errors.

Noted, not required: the Hangul filler (U+3164) counts as a letter, so a name made of it still looks blank. It takes deliberate effort, and a link holder can type any false name anyway.
